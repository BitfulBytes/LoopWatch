# Capturing Claude Code sessions

**Status:** proposed, awaiting approval (LW-3)
**Tested against:** Claude Code 2.1.355 on Linux, December 2026

## Decision

1. **Capture with synchronous command hooks.** Each hook writes one file to a local spool. A
   separate forwarder sends the spool to the service.
2. **No OpenTelemetry in the first version.** It loses events while the receiver is down, and
   cannot be turned on for a single repository.
3. **No transcript parsing in the first version.** The format is internal and lags the session.

What we give up for now:

- Token counts and cost.
- Thinking.
- A subagent's messages other than its final one.
- An explicit interruption marker for headless (`claude -p`) sessions. We infer it.

If cost becomes useful, add OTel later as an optional second source, joined on `session_id` and
`tool_use_id`.

## How this was tested

Short headless sessions, and interactive sessions driven through tmux, in a throwaway repository.
A hook recorded every payload as it arrived, and an OTLP/HTTP receiver on loopback recorded
telemetry. "Observed" below means seen in those runs. "Documented" means taken from the
[hooks](https://code.claude.com/docs/en/hooks) and
[monitoring](https://code.claude.com/docs/en/monitoring-usage) pages and not reproduced.

Not tested: macOS and Windows, MCP tools, auto mode denials, plan mode and questions to the user,
nested subagents, automatic compaction, logout, very large tool _input_, and closing a terminal in
the middle of a turn.

## Hooks or OpenTelemetry?

|                              | Command hooks                      | OpenTelemetry                                |
| ---------------------------- | ---------------------------------- | -------------------------------------------- |
| Prompt text                  | Yes                                | Opt-in                                       |
| Assistant text               | Main agent; subagents final only   | Opt-in                                       |
| Tool input                   | Full                               | Opt-in, truncated (documented)               |
| Tool output                  | Yes, large output cut (below)      | Size only in logs; content needs beta traces |
| Session end and interruption | Yes (see below)                    | No such event                                |
| Tokens and cost              | No                                 | Yes                                          |
| Timestamps and sequence      | None                               | Both                                         |
| Receiver down                | Unaffected (writes to disk)        | Events lost, no backfill (observed)          |
| Enable for one repository    | Yes, `.claude/settings.local.json` | No, exporter settings there are ignored      |

OTel's main log events, correlated by `session.id`, `prompt.id`, `tool_use_id` and `agent_id`, are
`user_prompt`, `assistant_response`, `tool_decision` (with who accepted or rejected),
`tool_result` (success, duration, error), `api_request` (tokens, cost), `api_error`,
`subagent_completed` and `compaction`. Each has `event.timestamp` and `event.sequence`. The
sequence counts per process, so it starts again when a session is resumed.

### Hook events to register

Every payload has `hook_event_name`, `session_id`, `cwd` and `transcript_path`. Most have
`prompt_id`. Events from inside a subagent also have `agent_id` and `agent_type`.

| Event                | Fields we use                                                       |
| -------------------- | ------------------------------------------------------------------- |
| `SessionStart`       | `source`: `startup`, `resume`, `fork`, `clear`, `compact`           |
| `SessionEnd`         | `reason`: `clear`, `resume`, `prompt_input_exit`, `logout`, `other` |
| `UserPromptSubmit`   | `prompt`                                                            |
| `MessageDisplay`     | `turn_id`, `message_id`, `index`, `final`, `delta`                  |
| `Stop`               | `last_assistant_message`, `background_tasks`                        |
| `StopFailure`        | `error`, `last_assistant_message`                                   |
| `Interrupt`          | `source`, `reason` (`stop`, `permission_denied`), `via`             |
| `PreToolUse`         | `tool_name`, `tool_input`, `tool_use_id`                            |
| `PostToolUse`        | the above plus `tool_response`, `duration_ms`                       |
| `PostToolUseFailure` | `tool_use_id`, `error`, `is_interrupt`, `duration_ms`               |
| `PostToolBatch`      | `tool_calls[]`: name, input, `tool_use_id`, response                |
| `PermissionRequest`  | `tool_name`, `tool_input` (no `tool_use_id`)                        |
| `PermissionDenied`   | `tool_use_id`, `reason` (documented, auto mode only)                |
| `SubagentStart`      | `agent_id`, `agent_type`                                            |
| `SubagentStop`       | `agent_id`, `agent_type`, `last_assistant_message`                  |
| `PreCompact`         | `trigger`                                                           |
| `PostCompact`        | `trigger`, `compact_summary`                                        |
| `Notification`       | `notification_type`, `message`                                      |
| `CwdChanged`         | `old_cwd`, `new_cwd` (documented)                                   |

Also present on many events: `permission_mode`, `model`, `effort`.

### What neither the payloads nor the table gives us

- **Git repository, branch and Claude Code version.** Derive the repository from `cwd`.
- **Exit code** as a field. A failure's `error` starts with `Exit code N`.
- **File changes made by shell commands.** `Edit` and `Write` results include `originalFile` and
  `structuredPatch`; a `Bash` redirect reports nothing about the file.
- **Test results.** They can only be inferred from commands.
- **Approval.** An approved call is a `PermissionRequest` followed by a result. Nothing says
  "approved".
- **Full large output.** `Bash` output is cut to 30,000 characters in `PostToolUse`, with
  `persistedOutputPath` and `persistedOutputSize` pointing at a file holding all of it.
  `PostToolBatch` carries only a short preview. **Capture must copy that file** when it sees the
  field, because it sits in Claude Code's own data directory.

## Session start, end, resume and interruption

A **session** is a `session_id`. It can be run by several processes, one after another, so it is
never permanently finished. `Stop` ends a response, not a session.

| What happened                             | What was emitted                                             |
| ----------------------------------------- | ------------------------------------------------------------ |
| New session                               | `SessionStart` `startup`                                     |
| Normal headless finish                    | `Stop`, `SessionEnd` `other`                                 |
| `/exit`                                   | `SessionEnd` `prompt_input_exit`                             |
| `--continue` / `--resume`                 | `SessionStart` `resume`, same `session_id`                   |
| `--fork-session`                          | `SessionStart` `fork`, new `session_id`, no parent reference |
| `/clear`                                  | `SessionEnd` `clear`, then a new session, `source` `clear`   |
| `/resume` inside a session                | `SessionEnd` `resume`, then `SessionStart` `resume`          |
| `/compact`                                | `PreCompact`, `SessionStart` `compact`, `PostCompact`        |
| Esc while a tool runs or text streams     | `Interrupt` `stop`. No `Stop`, no tool result                |
| Esc or "No" at a permission prompt        | `Interrupt` `permission_denied`                              |
| SIGINT, SIGTERM, SIGHUP to a headless run | `SessionEnd` `other`. No `Stop`, no `Interrupt`              |
| SIGKILL                                   | Nothing. A later resume carries no marker                    |
| API error                                 | `StopFailure`, then `SessionEnd` if the process exits        |

Rules for the mapper:

- A **turn** opens at `UserPromptSubmit` and closes at `Stop`, `StopFailure` or `Interrupt`.
- **Interrupted** (stated): an `Interrupt` event.
- **Interrupted** (inferred, mark it so): `SessionEnd` while a turn is still open.
- **Unknown**: no `SessionEnd`. The process may be running, or may have been killed. Never
  report this as ended.
- `SessionStart` `compact` is not a new run of the session.

## Subagents and parallel calls

- **Match a call to its result by `tool_use_id` only.** In one run, a subagent's call had a
  different `prompt_id` on `PreToolUse` and on `PostToolUse`.
- Parallel calls overlap: `PostToolUse` arrives in completion order. `PostToolBatch` lists the
  whole batch in request order, which identifies calls made together.
- **A call may get no result.** A call refused in a headless run, where nobody can approve it, has
  `PreToolUse`, `PermissionRequest` and `PostToolBatch` only, so the batch response is the only
  closing record. An interrupted call has nothing after `Interrupt`.
- Subagents are launched by an `Agent` tool call. Events inside carry `agent_id`.
- `SubagentStart` does **not** name the launching `tool_use_id`. The link is
  `tool_response.agentId` on the `Agent` call's `PostToolUse`. A background agent gets that at
  once; a foreground agent only when it finishes. Until then the parent is unknown.
- A background agent can outlive the `Stop` of the turn that launched it. In one interactive run
  the agent went to the background although the prompt asked for the foreground.

## Timestamps and ordering

Hook payloads have no timestamps and no sequence number, so **we assign both**:

- The capture script records `received_at` when it runs, and a unique spool ID.
- Order by `received_at`, with the spool ID as tie-break. This is receipt order, and only
  approximately causal: `MessageDisplay` was seen after its turn's `Stop`, and an `Agent` call's
  `PostToolUse` before its `SubagentStart`. Use IDs for relationships, never adjacency.
- The only timing from the source is `duration_ms` on tool results.
- The spool ID is also the deduplication key when the forwarder retries. Do not dedupe on
  content: identical payloads can be legitimate.

## When the service is down

A spool is enough, **if the hook writes to it directly**. Observed alternatives:

| Approach                                    | Result                                              |
| ------------------------------------------- | --------------------------------------------------- |
| `http` hook, nothing listening              | Session continues, event is lost                    |
| `async` command hooks, headless run exits   | Hooks still running were killed: 5 of 6 events lost |
| OTel exporter, receiver started mid-session | Only later events arrived                           |
| 30 large `cat >>` appends to one file       | 23 records corrupted                                |
| One file per event, written then renamed    | 30 of 30 intact                                     |

Requirements for the capture script:

- One file per event: write a temporary file, then rename it. Keep the spool outside the captured
  repository, readable only by the user (content is unredacted).
- **Always exit 0 and print nothing.** Exit code 2 blocks the action, and hook output can be added
  to the model's context or change its behaviour. Record the script's own failures in the spool.
- Be fast. Hooks block the session: a 2 second hook on six events made a 2 second run take 13.
  `SessionEnd` hooks share a 1.5 second budget, and one over it is cancelled. A Bun script started
  in about 9 ms here.
- Store the payload as received, and map it later.

Still lost: anything while hooks are disabled or not installed, a hook killed before its rename,
and events a killed process never emitted. A full disk is also a loss. The UI should not claim a
capture is complete.

## Supported and brittle

| Mechanism                                     | Standing                               |
| --------------------------------------------- | -------------------------------------- |
| Hook events and their main fields             | Documented                             |
| OTel metrics and log events                   | Documented                             |
| OTel traces                                   | Documented as beta                     |
| Shape of `tool_response` for each tool        | Varies by tool; treat as untyped       |
| `persistedOutputPath`                         | Observed; not checked against the docs |
| Transcript `.jsonl` and subagent `.meta.json` | Internal. Do not depend on them        |

Which version added `Interrupt` was not checked. Older Claude Code versions may not emit it.

Behaviour the mapper must allow for, none of which to rely on staying the same:

- A finished background task arrives as `UserPromptSubmit`. Its text starts with
  `<task-notification>`, and no field sets it apart from a typed prompt. Do not show it as one.
- A message typed while the agent is working is another `UserPromptSubmit` with the same
  `prompt_id`.
- Internal helpers emit `SubagentStop` with an empty `agent_type` and no `SubagentStart`
  (seen after responses and during compaction). These are not the user's subagents.
- After an API error, `MessageDisplay` carries the error text. It is not a model message.
- `MessageDisplay` covers the main agent only. An interrupted response has only the chunks already
  shown, none marked `final`.

Anything unrecognised should become `unmapped` with its raw payload kept.

## Changes to tickets

To apply once this is approved:

- **LW-4** (schema): hooks give no source timestamp, so drop it or make it optional; `duration_ms`
  is the only source timing. Turn state needs "interrupted", stated or inferred. A tool call needs
  a "no result" state and an optional "denied". A subagent's parent can be unknown until later.
- **LW-5** (spool): one file per event with rename, not an append. Copy persisted tool output.
  Register the events above, synchronously.
- **LW-8** (fixtures): add a refused call, an inferred interruption, a resumed session and a
  late subagent link.
- **LW-10** (session and prompt mapping): use the session rules above; separate task
  notifications from typed prompts; derive the repository from `cwd`.
- **LW-11** (install): write to `.claude/settings.local.json`, merge with existing hooks, and make
  sure the file is not committed.
- **LW-14** (session status): a session is never finally finished, and is unknown without a
  `SessionEnd`; decide how duration counts the gaps between runs.
- **LW-16** (tool calls): match on `tool_use_id`; close calls from `PostToolBatch` or `Interrupt`.
- **LW-18** (assistant messages): feasible from `MessageDisplay`; join chunks by `message_id` and
  `index`. Subagents give final messages only.
- **LW-24** (commands): parse the exit code from `error`; success has no exit code field.
- **LW-25** (subagent links): link through `tool_response.agentId`; allow it to arrive late.
- **LW-26** (forwarder): deduplicate on the spool ID.
- **LW-30** (capture gaps): some gaps cannot be detected, so do not imply completeness.
- **LW-32** (interrupted rule): cover both stated and inferred interruption.
- **LW-40** (analysis job): a session can end again after a resume, with new content, and a
  killed session never ends.
