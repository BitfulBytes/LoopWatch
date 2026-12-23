# Event schema v1

**Status:** proposed (LW-4), December 2026. The four decisions below need review.

The schema is in `packages/shared/src/event.ts`. It builds on the [capture decision](capture.md).

## 1. Session end and task success are separate, and neither is an event

"The session stopped" and "the task worked" are different questions, so nothing may derive one from
the other. Transcripts answer neither, so there is no `session.ended` event and no outcome field.

- **Status** (active or idle) is worked out from the time of the last event.
- **Outcome** belongs to the session summary and the report, and is `unknown` without a reliable signal.
- An interruption is recorded, as `session.interrupted`.
- A failed model request is recorded, in `error` on `assistant.message`.

## 2. Subagents and parallel calls are linked by call ID

- `callId` is on every event about a tool call, and matches a result to its call. Parallel calls have
  different call IDs, so results can arrive in any order.
- `subagent` is on every event a subagent produced. It holds the subagent's ID and
  `launchedByCallId`, the call that launched it. For a nested subagent, that call was itself made by a
  subagent, so following the links gives the whole chain.
- Calls with the same `modelResponse.id` were requested together.

## 3. The tool call is the parent of the command

One shell call produces a tool call event and a command event from the same transcript line. The
command is a detail of the tool call, so `parentEventId` on the command points to the tool call. File
changes and tests work the same way.

| Event               | Parent                |
| ------------------- | --------------------- |
| `command.started`   | `tool.call.started`   |
| `command.completed` | `tool.call.completed` |
| `command.failed`    | `tool.call.failed`    |
| `file.changed`      | `tool.call.completed` |
| `test.*`            | matching `command.*`  |

A parent always comes from the same line, so a mapper can build its ID without looking anything up,
and validation can check it. **To count activity once, count only events with no parent.**

## 4. Test events are always marked as inferred

Claude Code records a shell command, not a test run. LoopWatch recognises the test from the command
text, which can be wrong, so validation requires `inferred: true` on test events. The command itself is
not inferred.

`test.completed` means the test command reported no failure. That is weaker than "all tests passed":
`bun test || true` also completes.

If a later source reports tests directly, allowing `false` will not invalidate stored events.

## Left out because nothing can fill it

| Left out                        | Why                                                                       |
| ------------------------------- | ------------------------------------------------------------------------- |
| `session.ended`                 | Not recorded. See decision 1.                                             |
| `approval.required`             | A pending approval is often not written until it is answered.             |
| Exit code on completed commands | Only failures give one, in their text.                                    |
| Deleted files                   | Only shell commands delete files, and their file changes are not visible. |
| Test counts                     | They would have to be parsed from each test runner's output.              |
| Privacy flags                   | Content is kept in full, with no redaction.                               |

## Other choices

- **Event IDs** are `<session>:<record>:<type>`. The record is its `uuid`, or `<transcript>@<offset>`
  without one, where the transcript is `main` or the subagent ID. If one record gives several events of
  one type, the later ones end in `.1`, `.2` and so on.
- **`sequence`** orders events within one transcript. The line's byte offset plus the event's position
  within that line is enough, and is the same when a line is mapped again. Use `occurredAt` to
  compare across transcripts.
- **`tool.call.started` means requested.** The call may still be waiting for approval or be refused.
  Waiting time is kept apart from running time when the transcript shows it.
- **Unknown fields are rejected**, so a mapper mistake is caught instead of stored.
- **Zod** does the validation, so each type and its check are written once.

## Proposed database

SQLite, for LW-7 to implement. Three tables: what was read, how far reading got, and the events mapped
from it. Session summaries are worked out from events, so they are not part of this definition.

```mermaid
erDiagram
  transcripts ||--o{ raw_lines : "contains"
  raw_lines |o--o{ events : "maps to"
  events |o--o{ events : "is parent of"

  transcripts {
    TEXT file PK
    INTEGER next_offset
  }
  raw_lines {
    TEXT file PK, FK
    INTEGER byte_offset PK
    TEXT received_at
    TEXT content
  }
  events {
    INTEGER position PK
    TEXT id UK
    INTEGER schema_version
    TEXT session_id
    TEXT repository_path
    TEXT repository_branch "nullable"
    TEXT source_name
    TEXT source_version "nullable"
    TEXT subagent_id "nullable"
    TEXT launched_by_call_id "nullable"
    INTEGER sequence
    TEXT occurred_at "nullable"
    TEXT received_at
    TEXT type
    TEXT actor
    INTEGER inferred
    INTEGER copied_by_fork
    TEXT call_id "nullable"
    TEXT parent_event_id "nullable"
    TEXT raw_file FK "nullable"
    INTEGER raw_offset FK "nullable"
    TEXT payload
  }
```

### `transcripts`

One row per transcript file, including each subagent's.

| Column        | Maps to                                                               |
| ------------- | --------------------------------------------------------------------- |
| `file`        | The transcript file. Same value as `raw.file` on events               |
| `next_offset` | Where to continue reading: the byte after the last complete line read |

### `raw_lines`

Append-only. The primary key is `file` and `byte_offset` together.

| Column        | Maps to                                                        |
| ------------- | -------------------------------------------------------------- |
| `file`        | `raw.file`                                                     |
| `byte_offset` | `raw.offset`, where the line starts                            |
| `received_at` | When LoopWatch read the line. Its events use the same time     |
| `content`     | The line exactly as Claude Code wrote it, even if it is broken |

### `events`

One row per event. Every column except `position` maps to one event field.

| Column                | Event field                 | Notes                                                         |
| --------------------- | --------------------------- | ------------------------------------------------------------- |
| `position`            | None, set by the database   | Order of arrival, never reused. The cursor for paging and SSE |
| `id`                  | `id`                        | Unique, so a repeated event is ignored                        |
| `schema_version`      | `schemaVersion`             |                                                               |
| `session_id`          | `sessionId`                 |                                                               |
| `repository_path`     | `repository.path`           |                                                               |
| `repository_branch`   | `repository.branch`         | Null when unknown                                             |
| `source_name`         | `source.name`               | `claude-code`                                                 |
| `source_version`      | `source.version`            | Null when unknown                                             |
| `subagent_id`         | `subagent.id`               | Null for the main agent, where `subagent` is null             |
| `launched_by_call_id` | `subagent.launchedByCallId` | Matches `call_id` of the launching call                       |
| `sequence`            | `sequence`                  | Order within one transcript                                   |
| `occurred_at`         | `occurredAt`                | UTC text, so it sorts by time                                 |
| `received_at`         | `receivedAt`                | UTC text                                                      |
| `type`                | `type`                      |                                                               |
| `actor`               | `actor`                     |                                                               |
| `inferred`            | `inferred`                  | 0 or 1                                                        |
| `copied_by_fork`      | `copiedByFork`              | 0 or 1                                                        |
| `call_id`             | `callId`                    | Null when the event is not about a tool call                  |
| `parent_event_id`     | `parentEventId`             | Matches `id` of the parent. Null when there is no parent      |
| `raw_file`            | `raw.file`                  | With `raw_offset`, points to `raw_lines`                      |
| `raw_offset`          | `raw.offset`                | Both are null when `raw` is null                              |
| `payload`             | `payload`                   | JSON. Its shape depends on `type`, see `event.ts`             |

### Why it looks like this

- **The payload is one JSON column.** Its shape differs per type and is already validated, so a new
  event type needs no migration. The fields used to find, link and order events have columns.
- **`position` is for delivery, not for display.** Late events get a higher position, so a client that
  resumes from its last one misses nothing. The timeline sorts by `occurred_at`, then `sequence`.
- **`parent_event_id` is not a foreign key.** Event validation already checks the link, and a replayed
  event may arrive before its parent.
- **Indexes:** `(session_id, position)` to read a session, `(session_id, call_id)` to match a call with
  its result, and `(raw_file, raw_offset)` to replace the events of a line.
- **One transaction** stores a line, its events and `next_offset`, so a restart neither loses nor
  repeats anything.

**For LW-7 to settle:**

- Mapping a line again gives its events new positions. An open page has to reload the session, or it
  shows both the old and the new version.
- Full output that Claude Code saved under `tool-results/` is only copied into `payload`. If that file
  is gone when the line is mapped again, the full output is lost unless it is carried over.

## Not checked against real records

LW-4 had no signed-in Claude Code to sample, so it relies on the LW-3 findings. LW-16 should confirm
which values approval records use for who decided (`decidedBy` allows `user`, `policy` or null).
