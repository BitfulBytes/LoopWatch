# Event schema v1

**Status:** accepted (LW-4), December 2026.

Events are defined and validated in `packages/shared/src/event.ts`, based on the
[capture decision](capture.md). They are stored in SQLite as below. In `events`, the text on the right
is the event field that the column holds.

```mermaid
erDiagram
  transcripts ||--o{ raw_lines : "contains"
  raw_lines ||--o| full_outputs : "was cut, full text in"
  raw_lines |o--o{ events : "maps to"
  events |o--o{ events : "is parent of"

  transcripts {
    TEXT file PK "one per agent or subagent"
    INTEGER next_offset "where to continue reading"
    TEXT launched_by_call_id "subagents only, from .meta.json"
  }
  raw_lines {
    TEXT file PK, FK
    INTEGER byte_offset PK "where the line starts"
    TEXT received_at
    TEXT content "the line, unchanged"
    TEXT uuid "of the record, computed from content, nullable"
  }
  full_outputs {
    TEXT file PK, FK
    INTEGER byte_offset PK, FK "the line with the cut output"
    TEXT content "from tool-results/"
  }
  events {
    INTEGER position PK "arrival order, set by SQLite"
    TEXT id UK "id"
    INTEGER schema_version "schemaVersion"
    TEXT session_id "sessionId"
    TEXT repository_path "repository.path"
    TEXT repository_branch "repository.branch, nullable"
    TEXT source_name "source.name"
    TEXT source_version "source.version, nullable"
    TEXT subagent_id "subagent.id, nullable"
    TEXT launched_by_call_id "subagent.launchedByCallId, nullable"
    INTEGER sequence "sequence"
    TEXT occurred_at "occurredAt, nullable"
    TEXT received_at "receivedAt"
    TEXT type "type"
    TEXT actor "actor"
    INTEGER inferred "inferred, 0 or 1"
    INTEGER copied_by_fork "copiedByFork, 0 or 1"
    TEXT call_id "callId, nullable"
    TEXT parent_event_id "parentEventId, nullable"
    TEXT raw_file FK "raw.file, nullable"
    INTEGER raw_offset FK "raw.offset, nullable"
    TEXT payload "payload, as JSON"
  }
  quarantined_events {
    INTEGER id PK
    TEXT received_at
    TEXT error "why it is invalid"
    TEXT content UK "the event as received, as JSON"
  }
```

## Decisions

### 1. Session end and task success are separate, and neither is stored

Transcripts record neither, so there is no `session.ended` type and no outcome column.

- **Status** is not shown. A transcript is a snapshot, so nothing is "active" or "idle" (LW-79).
- **Outcome** belongs to the session summary and report. It names what the events
  show, such as a failed command or changed files, and never claims success.
- Interruptions (`session.interrupted`) and failed model requests (`error` in the `assistant.message`
  payload) are stored.

### 2. Subagents and parallel calls are linked by `call_id`

- Every event of one tool call has the same `call_id`, so parallel results can arrive in any order.
- Every event from a subagent has its `subagent_id`, and a `launched_by_call_id` that matches the
  `call_id` that launched it. Nested subagents form a chain.

### 3. The tool call is the parent of the command

One transcript line can give several events. `parent_event_id` links the more specific event to the
general one:

- `tool.call.*` → `command.*` → `test.*`
- `tool.call.completed` → `file.changed`

**To count activity once, count only rows where `parent_event_id` is null.**

### 4. Test events always have `inferred = 1`

Claude Code records a command, not a test run. LoopWatch recognises tests from the command text, which
can be wrong. `test.completed` means only that the command reported no failure.

### 5. `id` is built from the source, and `position` from arrival

- `id` is `<session>:<record>:<type>`, so reading a line twice cannot store an event twice. The record
  is its `uuid`, or `<main or subagent ID>@<byte offset>` without one. Further events of the same type
  from one record end in `.1`, `.2` and so on.
- A tool result can be written before its request. It is stored at once, without a duration. When the
  request arrives, the complete event takes its place, with the same `id`, a new `position`, and a
  `sequence` after the request.
- `position` is never reused. Clients resume from the last one they saw, so late events are not missed.
- The timeline sorts by `occurred_at`, then `sequence`, which gives the order within one transcript.

### 6. `payload` is one JSON column

Its shape depends on `type` and is validated before storing, so a new type needs no migration. Fields
used to find, link or order events have their own columns.

### 7. Events can always be rebuilt from stored data

After a mapper fix, events are deleted and created again from the other three tables.

- Claude Code keeps long output, and the call that launched a subagent, in separate files that may later
  be deleted. Both are copied when first read, to `full_outputs` and `transcripts.launched_by_call_id`.
- Rebuilt events get a new `position`, so an open page receives them again. It keeps one event per `id`,
  and the latest replaces the older one.
- `bun run remap` does this for every transcript. If a new event is invalid, that transcript keeps its
  old events.
- An event that the fix no longer creates, or creates under another `id`, stays on an open page until it
  is refreshed.

### 8. A replaced transcript keeps both versions

Claude Code only ever added to its files in our tests. If a file is replaced anyway, the reader starts
again from the beginning, and the store compares each line with the one it has at that offset.

- From the first difference on, the old lines move to a transcript named `replaced-<n>:<file>`, together
  with their full outputs and events. The new lines are stored under the normal name.
- Old events stay in the timeline, because they did happen. Records that are in both versions give one
  event.
- An `id` can hold a byte offset, so an old and a new line can lead to the same one. The event from the
  newer line then takes the place of the old one, with a new `position`.

### 9. An invalid event is set aside, and the rest of its batch is stored

- It goes to `quarantined_events` as it was received, with the reason. The sender is told which events
  were invalid, and the server logs why, without quoting their content.
- The batch still counts as received. Otherwise the sender would repeat it forever, and one bad event
  would hold back every event after it.
- An event is also invalid when `raw` points to a line that is not stored, because it could not be rebuilt.
- The same invalid event is kept once, so repeating a batch changes nothing.

### 10. A session belongs to the first Git repository it is in

This was decided in LW-26. The main transcript decides, from the `cwd` of its lines, for all its lines and
subagents.

- Folders outside every repository are passed over. A session can start in a folder above a chosen
  repository, and is then stored from its start once it moves inside. Until then nothing of it is stored.
- A session that starts in a repository that was not chosen is never stored, also when it moves to a
  chosen one. A folder that no longer exists counts as such a repository, unless it was inside a chosen one.
- A stored session keeps its repository when it moves elsewhere.

### 11. Sessions are compared in the database

A session that continues another one repeats its records without marking them
([capture decision](capture.md#what-the-reader-must-handle)). The mapper sees one transcript, so the server
looks for the same `uuid` in the stored lines of other sessions, through an index on `raw_lines.uuid`.

- The adapter decides which of the two is the copy. The server passes what that session repeats to the
  mapper, which sets `copied_by_fork` and adds `session.forked`.
- Either session can be read first, and new lines can change which one is the copy. Both are then mapped
  again, in the same transaction as those lines. An open page gets the new events. If a session turns out
  to be the original after all, the page shows its old `session.forked` until it is refreshed.
- `bun run remap` compares them as well. The result only depends on stored lines.
- When the original is not stored, nothing is marked.
- Without a `continued-in` record, an original that stopped at the last shared record and goes on after
  the new session did is taken for the copy. The work still counts once, but the link points the wrong way.

Comparing when a page is read was the alternative. It needs no index, but every reader of events would have
to know about it, and listing sessions would have to compare all of them.

### 12. Only hooks that changed something become events

This was decided in LW-61, with counts from 1,478 public sessions.

- `hook.failed` and `hook.blocked` cover hooks that did not work or that blocked something. Hooks that worked
  are about seven times as common and change nothing, so they are left out.
- A hook on a tool call has its `call_id`. Any other hook has none, and stands on its own.
- When a hook refuses a call, or allows one, the call also gets its `approval.*` event, with `decidedBy`
  `policy`.
- A hook that timed out has the reason `timed-out`. Older versions of Claude Code do not record why a hook was
  stopped, so there a timeout has the reason `cancelled`.
- `model.request.failed` is a request that was tried again. The one that the agent gave up on is still an
  `assistant.message` with an `error`. Retries are stored one by one, and the timeline shows them as one.
- `prompt.submitted` with the actor `system` was sent by a schedule, a pull request monitor, or Claude Code
  going on after a usage limit.
- `goal.updated` says that a goal was set, reached or not reached yet.
- Saved memories (`memory_saved`) are left out: there were two in all sessions.

### 13. What Claude Code did by itself has its own types

This was decided in LW-57.

- `context.compacted` covers both kinds of compaction. `removed` says whether the conversation became a
  summary or only old tool output was taken out.
- `model.changed` is a switch that Claude Code made. The messages withdrawn after a refusal are never
  written to the transcript, so the timeline has none to mark. The `fallback` block in the next reply
  repeats the switch and gives no event.
- `agent.notice` is what Claude Code told the user. Notices that a hook ran or worked are left out, like
  every other hook that worked.
- `subagents.stopped` does not say which subagents, because the transcript does not.

### 14. A session's title is worked out when it is read

This was decided in LW-65. `sessionTitle` in `packages/shared` is used for the list, the page and the browser
tab. It takes the first of these that is there, and shows its first line, up to 80 characters:

1. The latest `session.named`, from Claude Code's `custom-title` records. Those are repeated around each
   model request, so only a change gives an event. An empty one takes the name away.
2. The note (`isNote`) that the session started with, when another agent started it. Several sessions can
   start from one message of the user and all quote it, but each has its own note.
3. The first request.

- The title of a project thread would be better than a note, but no stored line holds it.
- A `custom-title` record has no time, version or branch, so `session.named` has none either.
- Sessions stored before LW-65 keep the first request as their title until `bun run remap`.

## Left out because nothing can fill it

- **`approval.required` events:** a pending approval is often not written until it is answered.
- **Exit code of a successful command:** only failures state one.
- **End of a background command:** its call completes as soon as it is in the background, so it only has
  `command.started`.
- **Deleted files:** changes made by shell commands are not visible.

## What prompts record

A prompt has an `attachments` list that names each `image` or `document` sent with it. The content itself
is only in the raw line. The field is left out when nothing was attached, and in events from before LW-63
until they are mapped again.

## What relayed messages record

Based on 15 relays in 3 sessions of 2.1.355 (LW-58).

- A session that works for a project thread gets messages that another Claude passes on. One transcript
  line can hold that Claude's note and quotes of several people, so each becomes a `message.relayed` event
  of its own. `actor` is who wrote it: `user`, or `assistant` for another Claude.
- What the user writes in the thread itself is a `prompt.submitted`, without the tags around it.
- Later relays quote old messages again. Each has an ID, and only the first one in a transcript gives an
  event. A note has no ID and is always kept.
- `occurredAt` is when the message reached the session, not when it was written.
- Text that the server adds around the messages is left out. A relay without any message we recognise
  becomes `unmapped`.
- `isNote` marks the note, which the other Claude wrote for this session. Quotes do not have the field.

## What approvals record

Checked against throwaway sessions in 2.1.303, 2.1.357 and 2.1.358 (LW-16).

- `decidedBy` is `user` when the user answered, and `policy` when a rule, a mode or a hook decided
  without asking. It is null when the transcript names something we do not know.
- An approval is only written with the result. Its `occurredAt` is the time of `call-started`, or null
  when the call has none.
- A call that the user stopped is `interrupted`, not `refused`. Older versions write the same for both,
  so there it is always `interrupted`, without an approval event.

Checked again in 2.1.358 for LW-66, with approvals, refusals, questions, plans and calls that were stopped.

- A wait is only reported when the user is known to have decided. A stopped call does not record who
  allowed it, so it has no wait, also when the user did approve it first.
- Calls in one reply that may change something run one after the other, and the user is asked about each
  when its turn comes. So a wait starts when the previous call ended, not when the call was requested. The
  rest is queueing, which is not reported.
- An answered question (`AskUserQuestion`) has no `call-started`. All of its time is a wait.
- Plan approval (`ExitPlanMode`) is recorded like any other approval.
- `WebFetch` has no `call-started` either. Its duration includes the wait, because nothing tells them apart.
- The time between the end of a turn and the next message is not a wait. The user may be away, and the
  next message can come from another agent.
