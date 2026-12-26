# Capture Claude Code sessions from their transcripts

**Status:** replaced by the [transcript viewer](transcript-viewer.md) (LW-81), December 2026. LoopWatch no
longer follows, stores or shows live sessions. The version tagged `local-capture` does. Accepted in LW-3.
**Still true:** what this says about the transcript format, mostly under
[What the reader must handle](#what-the-reader-must-handle). The parser relies on it.
**Tested on:** Linux, mostly Claude Code 2.1.355 and 2.1.357, in about 200 short sessions.

## Decision

LoopWatch follows the transcript files that Claude Code already writes. Version one has no hooks, no
OpenTelemetry and no spool of our own.

```mermaid
flowchart LR
  CC[Claude Code] -->|appends records| T[(Transcript files)]
  T -->|follow from last offset| R[Reader and mapper]
  R -->|raw record + event| DB[(SQLite)]
  DB --> UI[Live timeline and reports]
```

The transcript is the most complete source, and it is already on disk when LoopWatch is not running.
That makes it the spool. Nothing is installed in the watched repository, and nothing runs inside the
session.

## Options compared

|                                | Transcripts                 | Hooks              | OpenTelemetry                 |
| ------------------------------ | --------------------------- | ------------------ | ----------------------------- |
| Prompts, tool input and output | Yes                         | Yes                | Opt-in                        |
| Tokens and cost                | Yes                         | No                 | Yes                           |
| Who approved or refused a call | Yes                         | No                 | Yes                           |
| Everything a subagent said     | Yes                         | Last message only  | Opt-in                        |
| Branch and source timestamps   | Yes                         | No                 | Timestamps only               |
| Tool call shown live           | About 0.1 s after it starts | Immediately        | Batched, every 5 s by default |
| "Waiting for approval" live    | Not reliably                | Yes                | No, reported afterwards       |
| Text while it is being written | No, when complete           | Yes                | No                            |
| Explicit session end           | No                          | Yes, unless killed | No                            |
| LoopWatch not running          | Nothing lost                | Needs a spool      | Lost after about 12 s         |
| Sessions from before LoopWatch | Yes                         | No                 | No                            |
| Setup                          | None                        | Per repository     | Per user, not per repository  |
| Format                         | Internal, can change        | Documented         | Documented, traces are beta   |

**Why not hooks as well?** They add four things: a live "waiting for approval" state, text as it is
written, an explicit session end, and a marker when a prompt is interrupted before any reply. None is
needed to explain a run. In return we would need an installer, a script that blocks the session, a
spool, and a merge of two sources that share no message ID. Hooks can be added later as a live signal
without changing the stored data.

**Why not OpenTelemetry?** The [Agent SDK page](https://code.claude.com/docs/en/agent-sdk/observability)
describes the same telemetry as the CLI. It needs a running receiver and cannot be enabled by a
repository. `OTEL_LOG_RAW_API_BODIES=file:<dir>` does write to disk without a receiver, but it holds
raw model requests, not tool decisions or session events. What it adds is per-request detail, such as
time to first token and retries, which we do not need now.

## What the reader must handle

- **Files.** `~/.claude/projects/<folder>/<session>.jsonl`, plus `<session>/subagents/*.jsonl`,
  `<session>/subagents/workflows/<workflow>/agent-*.jsonl` and `<session>/tool-results/`.
  `CLAUDE_CONFIG_DIR` moves the root.
- **Folder.** Take it from the `cwd` field, because the folder name is a lossy form of the path.
- **Growing.** Files only ever grew (890 of 890 snapshots). The last line can be half-written.
- **Identity.** Use the session ID plus the record `uuid`. Some record types have no `uuid`, so use
  the byte offset for those.
- **Renamed or moved files.** `check-transcripts` takes the session and subagent from the path. A file that
  somebody opens can have any name, so `identifyRecords` finds them in the lines. Session details have the file's own
  session ID, also in a fork that has done nothing yet. A subagent's messages have `isSidechain` and
  `agentId` (checked with scripted 2.1.358 sessions, LW-74).
- **Opened files.** `openTranscripts` turns files that somebody chose into sessions, without the files
  beside them. The `.meta.json` of a subagent is then missing, so its launching call is the one whose result
  has a line `agentId: <id>`, or else the one with the same prompt. That gave the same calls as the
  `.meta.json` files of a scripted 2.1.358 session (LW-78). Nothing links the subagents of a workflow to its
  call. Reading runs on the page itself, not in a web worker: in Chromium, 60 MB with 14,400 lines took 0.5
  seconds, and 50 MB with 45,000 short lines 1.6 seconds.
- **Forks.** A forked session repeats its parent's records with the same `uuid`s. Count those once when
  comparing sessions, or a fork looks like a recurring problem. A fork made in the desktop app keeps the
  parent's `sessionId` on them. Other forks replace it: `/branch` marks them with `forkedFrom`.
  `--fork-session` does not, but its replies carry the original `requestSessionId` and its prompts keep
  their original ID in `turnPromptId`.
- **Continued sessions.** A session can also go on in a new file that repeats records of the old one,
  sometimes only from its middle. The copies carry the new session's ID and nothing marks them. A
  `continued-in` record in the old file names the new session, but it is often missing, and the old file
  can grow after it. So sessions are compared by `uuid`, and the copy is the one whose own work started
  later. That fits all 8 such pairs in about 1,550 sessions (LW-60). LoopWatch shows it as a fork.
- **Resumes.** Not recorded. `cost-state` is written when Claude Code leaves a session, so activity after
  it means a resume. Infer it and label it as inferred. A resume after a crash is missed.
- **Tokens.** One model message can span several records that repeat its usage. Count each
  `message.id` once. Totals then matched Claude Code's own in 79 of 79 runs.
- **Order.** A tool result can be a few lines before its request (373 calls in 113 of 1,478 public
  sessions, 2.1.69 to 2.1.177). Match them by call ID, in either order.
- **Large output.** `Bash` output is cut at 30,000 characters. The full text is in `tool-results/`.
- **Waiting time.** In interactive sessions, `call-started` marks when an approved call began (within
  17 ms, 17 of 17). The gap since the request is time spent waiting for the user.
- **Subagents.** The `.meta.json` beside each subagent file names the call that launched it.
- **Server-side tools.** Tools that run on the model's server, such as the advisor, have their request and
  their result as blocks inside replies. There is no `user` record with the result, and no approval.
- **Old subagent progress.** Up to 2.1.84, the parent transcript also has `progress` records of type
  `agent_progress`. They are skipped, because they only repeat the subagent's tool calls and results. A
  scripted 2.1.84 session had the same call IDs in the subagent's own file, which LoopWatch reads. One in
  2.1.85 no longer had the copies. If the subagent's file is lost, as in some public samples, its work is
  not shown (LW-62).
- **Unknown records.** Most lines are Claude Code's own bookkeeping: list those types and skip them. Only what we
  do not recognise becomes `unmapped`. That is a record type, or something inside a known record, such as
  a kind of attachment or a way for a call to end. `mapping/shapes.ts` lists what is known, and
  `bun run check-transcripts` compares it with real transcripts.

## What we give up

- **A pending approval may be invisible.** In 9 of 17 runs the call was not written until the user
  answered. The timeline should say "no activity observed", never "stuck".
- **Assistant text appears when complete.** Text cut off by a killed process is lost.
- **Session end is inferred.** Sessions can be resumed, so "ended" was never final. Every session
  can be opened, and none is shown as active or idle (LW-79).
- **Early interruptions have no marker.** Pressing Esc before any reply leaves a prompt with no answer
  (6 of 6). Infer it and label it as inferred. Later interruptions are marked.
- **Not available from any source we tried:** files changed by shell commands, and reliable thinking
  text.

## Main risk

Anthropic calls the transcript format internal and says any release may change it. One reader
handled eight releases, from 2.1.87 to 2.1.357, although approval and cost records only exist from
2.1.303. We limit the risk by storing raw lines, keeping all format knowledge in
`packages/claude-code-adapter`, and testing the reader against new releases.

Claude Code also deletes transcripts after 30 days by default, and users can turn them off. Without
them there is nothing to capture, and LoopWatch should say so.

**Revisit this decision if** a release breaks the reader in a way we cannot fix quickly, or if live
"waiting for approval" becomes important. In both cases, look at hooks first.

## Prior art

[Spool](https://github.com/paperboytm/spool) (MIT) also reads local transcripts rather than
installing capture hooks. Ideas worth borrowing: scan on start and then watch, ignore duplicate
`uuid`s on insert, and re-read files when the parser version changes. We differ in two ways: it waits
for a file to settle and re-reads all of it, while we need live updates, and it skips subagent files.

## Not tested

macOS and Windows, the desktop app, cloud sessions, long sessions, and automatic compaction. LW-39
should cover the user's own machine.
