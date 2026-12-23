# LoopWatch

A local-first playground for understanding coding-agent sessions and improving the next run.

## Requirements

[Bun](https://bun.sh) 1.5 or later (the version CI uses is in `.bun-version`). Node.js is not needed.

## Install, run, check

```bash
bun install
```

```bash
bun run dev
```

Then open <http://127.0.0.1:5173>. The page calls the server's health endpoint
(<http://127.0.0.1:4600/api/health>) and shows the result.

```bash
bun run check
```

`check` runs lint and formatting (Biome), typechecking and tests (`bun test`, run in each workspace). CI runs the same command.
`bun run format` fixes formatting and safe lint issues. To run only the tests, use `bun run test`;
plain `bun test` at the root does not give the web tests a DOM.

## Ports

Both listen on loopback only. To run a second copy (for example from another worktree), change them:

```bash
LOOPWATCH_PORT=4601 LOOPWATCH_WEB_PORT=5174 bun run dev
```

## Try the transcript reader

```bash
bun run --cwd packages/claude-code-adapter follow
```

This follows your own Claude Code sessions and prints one line per record: its type, size, position
and how long it took to arrive. It never prints what was said, and it only reads. Stop it with Ctrl+C.

## Layout

| Path                           | Contents                                       |
| ------------------------------ | ---------------------------------------------- |
| `apps/server`                  | Local service (Bun, Hono)                      |
| `apps/web`                     | Web UI (React, Vite, Tailwind)                 |
| `packages/shared`              | Types and validation shared between workspaces |
| `packages/claude-code-adapter` | Claude Code capture and event mapping          |
| `packages/fixtures`            | Invented sessions for tests and UI work        |
| `docs/decisions`               | Technical decisions                            |
| `tools/pr-gate`                | Pull request checks, not part of the app       |
