# Event schema v1

**Status:** accepted (LW-4), December 2026. Events were stored in SQLite until LW-81. How that worked is in
this file at the tag `local-capture`.

Events are defined and validated in `packages/shared/src/event.ts`, and made from the lines of a transcript.
What is known about those is in the [capture decision](capture.md#what-the-reader-must-handle). Events only
exist in the memory of the page, and are made again each time a file is opened
([transcript viewer](transcript-viewer.md)).

## Decisions

### 1. Session end and task success are separate, and neither is an event

Transcripts record neither, so there is no `session.ended` type and no outcome field.

- **Status** is not shown. A transcript is a snapshot, so nothing is "active" or "idle" (LW-79).
- **Outcome** belongs to the session summary and report. It names what the events
  show, such as a failed command or changed files, and never claims success.
- Interruptions (`session.interrupted`) and failed model requests (`error` in the `assistant.message`
  payload) are events.

### 2. Subagents and parallel calls are linked by `callId`

- Every event of one tool call has the same `callId`, so parallel results can arrive in any order.
- Every event from a subagent has its `subagent.id`, and a `subagent.launchedByCallId` that matches
  the `callId` that launched it. Nested subagents form a chain.

### 3. The tool call is the parent of the command

One transcript line can give several events. `parentEventId` links the more specific event to the
general one:

- `tool.call.*` → `command.*` → `test.*`
- `tool.call.completed` → `file.changed`

**To count activity once, count only events where `parentEventId` is null.**

### 4. Test events always have `inferred: true`

Claude Code records a command, not a test run. LoopWatch recognises tests from the command text, which
can be wrong. `test.completed` means only that the command reported no failure.

- Common test runners are recognised, and scripts named after tests (LW-89). A script such as `bun run check`
  can run tests too, but its name does not say so, so it is not.
- A test run without `test.completed` or `test.failed` has an unknown result. In `bun test | tail`, the command
  returns what `tail` does. In the background, it is still running.

### 5. `id` is built from the source

- `id` is `<session>:<record>:<type>`, so reading a line twice gives the same event. The record
  is its `uuid`, or `<main or subagent ID>@<byte offset>` without one. Further events of the same type
  from one record end in `.1`, `.2` and so on.
- A tool result can be written before its request. It is mapped at once, without a duration. When the
  request comes, the complete event takes its place, with the same `id` and a `sequence` after the request.
- The timeline sorts by `occurredAt`, then `sequence`, which gives the order within one transcript.

### 6. An event that does not fit the schema becomes a warning

The pages rely on the schema, so `openTranscripts` checks every event. An invalid one is replaced by a
`collector.warning`, and the rest of the file is shown.

### 7. A session belongs to the folder it started in

The first `cwd` in the main transcript decides, for all its lines and subagents. A browser cannot run Git, so
worktrees and subfolders of a repository are folders of their own.

### 8. Sessions are compared when they are opened

A session that continues another one repeats its records without marking them
([capture decision](capture.md#what-the-reader-must-handle)). The mapper sees one transcript, so
`openTranscripts` looks for the same `uuid` in the other open sessions.

- What a session repeats goes to the mapper, which sets `copiedByFork` and adds `session.forked`.
- A new file can change which session is the copy, so all open files are then mapped again.
- When the original is not open, nothing is marked.
- Without a `continued-in` record, an original that stopped at the last shared record and goes on after
  the new session did is taken for the copy. The work still counts once, but the link points the wrong way.

### 9. Only hooks that changed something become events

This was decided in LW-61, with counts from 1,478 public sessions.

- `hook.failed` and `hook.blocked` cover hooks that did not work or that blocked something. Hooks that worked
  are about seven times as common and change nothing, so they are left out.
- A hook on a tool call has its `callId`. Any other hook has none, and stands on its own.
- When a hook refuses a call, or allows one, the call also gets its `approval.*` event, with `decidedBy`
  `policy`.
- A hook that timed out has the reason `timed-out`. Older versions of Claude Code do not record why a hook was
  stopped, so there a timeout has the reason `cancelled`.
- `model.request.failed` is a request that was tried again. The one that the agent gave up on is still an
  `assistant.message` with an `error`. Retries are separate events, and the timeline shows them as one.
- `prompt.submitted` with the actor `system` was sent by a schedule, a pull request monitor, or Claude Code
  going on after a usage limit.
- `goal.updated` says that a goal was set, reached or not reached yet.
- Saved memories (`memory_saved`) are left out: there were two in all sessions.

### 10. What Claude Code did by itself has its own types

This was decided in LW-57.

- `context.compacted` covers both kinds of compaction. `removed` says whether the conversation became a
  summary or only old tool output was taken out.
- `model.changed` is a switch that Claude Code made. The messages withdrawn after a refusal are never
  written to the transcript, so the timeline has none to mark. The `fallback` block in the next reply
  repeats the switch and gives no event.
- `agent.notice` is what Claude Code told the user. Notices that a hook ran or worked are left out, like
  every other hook that worked.
- `subagents.stopped` does not say which subagents, because the transcript does not.

### 11. A session's title is worked out when it is read

This was decided in LW-65. `sessionTitle` in `packages/shared` is used for the list, the page and the browser
tab. It takes the first of these that is there, and shows its first line, up to 80 characters:

1. The latest `session.named`, from Claude Code's `custom-title` records. Those are repeated around each
   model request, so only a change gives an event. An empty one takes the name away.
2. The note (`isNote`) that the session started with, when another agent started it. Several sessions can
   start from one message of the user and all quote it, but each has its own note.
3. The first request.

- The title of a project thread would be better than a note, but no line holds it.
- A `custom-title` record has no time, version or branch, so `session.named` has none either.

## Left out because nothing can fill it

- **`approval.required` events:** a pending approval is often not written until it is answered.
- **Exit code of a successful command:** only failures state one.
- **End of a background command:** its call completes as soon as it is in the background, so it only has
  `command.started`.
- **Deleted files:** changes made by shell commands are not visible.

## What prompts record

A prompt has an `attachments` list that names each `image` or `document` sent with it. The content itself
is only in the transcript. The field is left out when nothing was attached.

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
