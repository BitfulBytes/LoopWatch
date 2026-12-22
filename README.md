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

`check` runs lint and formatting (Biome), typechecking and tests (Vitest). CI runs the same command.
`bun run format` fixes formatting and safe lint issues. Run tests with `bun run test`, not
`bun test`, which starts Bun's own test runner instead of Vitest.

## Ports

Both listen on loopback only. To run a second copy (for example from another worktree), change them:

```bash
LOOPWATCH_PORT=4601 LOOPWATCH_WEB_PORT=5174 bun run dev
```

## Layout

| Path                           | Contents                                       |
| ------------------------------ | ---------------------------------------------- |
| `apps/server`                  | Local service (Bun, Hono)                      |
| `apps/web`                     | Web UI (React, Vite, Tailwind)                 |
| `packages/shared`              | Types and validation shared between workspaces |
| `packages/claude-code-adapter` | Claude Code capture and event mapping          |
