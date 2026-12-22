# LW-3 review: capture experiments

Scripts that rerun and extend the experiments behind the capture proposal. They start real Claude
Code sessions on your account (about 160 short runs, mostly Haiku) in throwaway repositories.

`results/` holds counts and event names only. Raw captures go to `LW_WORK`, outside the repository,
because they contain full session content.

```bash
export LW_WORK=/tmp/loopwatch-spike
```

```bash
bun spikes/lw-3/headless.ts
```

```bash
bun spikes/lw-3/interactive.ts 1 && bun spikes/lw-3/interactive.ts 2
```

```bash
bun spikes/lw-3/spool.ts && bun spikes/lw-3/otel-outage.ts
```

For the version tests, install each release as `<dir>/<version>/node_modules/.bin/claude`, set
`LW_VERSIONS=<dir>`, then:

```bash
bun spikes/lw-3/versions.ts && bun spikes/lw-3/followups.ts
```

Then recompute every claim from the raw captures:

```bash
bun spikes/lw-3/verify.ts
```

To see what one of your own transcripts holds (it prints counts, never content):

```bash
bun spikes/lw-3/transcript.ts ~/.claude/projects/<project>/<session>.jsonl
```

| File             | Purpose                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `record.sh`      | Hook that saves the payload and a copy of the transcript as it is |
| `headless.ts`    | `claude -p` scenarios, repeated                                   |
| `interactive.ts` | Terminal scenarios through tmux: Esc, refuse, approve, compact    |
| `spool.ts`       | Concurrent write strategies at three record sizes                 |
| `otel-outage.ts` | How long the OpenTelemetry receiver can be down                   |
| `versions.ts`    | The same session and reader on several Claude Code releases       |
| `followups.ts`   | Unknown hook names, tail latency, thinking, backfill              |
| `transcript.ts`  | The tolerant transcript reader                                    |
| `verify.ts`      | Recomputes `results/claims.json` from the raw captures            |

Needs `tmux` and `git`. Tested on Linux only.
