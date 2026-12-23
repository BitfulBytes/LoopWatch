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

## Not checked against real records

LW-4 had no signed-in Claude Code to sample, so it relies on the LW-3 findings. LW-16 should confirm
which values approval records use for who decided (`decidedBy` allows `user`, `policy` or null).
