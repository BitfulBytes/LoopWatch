# LoopWatch

See `README.md` for commands and layout.

- Use Bun for everything: `bun add`, `bun run`, `bunx`. No npm, pnpm or Node-only tooling.
- Run `bun run check` before committing.
- Needs Bun 1.5 or later.
- Tests use `bun:test`. Run them with `bun run test` from the root, or `bun test` inside a workspace.
  Plain `bun test` at the root skips the per-workspace config, so web tests fail there.
- Only `apps/web` tests get a DOM (`apps/web/bunfig.toml`). Call Testing Library's `cleanup` in
  `afterEach`.
- Import local files with their `.ts` / `.tsx` extension.
- Workspaces share code through package names (`@loopwatch/shared`), not relative paths.
- The server must only listen on loopback.
- This repo is public. Never commit captured session content, secrets or personal paths.
- Write pull request descriptions with the `pr` skill. `docs/pr-gate.md` explains the one-way and
  two-way door labels.
