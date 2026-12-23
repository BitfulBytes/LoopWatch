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
- `apps` and `packages` are the product. `tools` is for running this repository, so the product must not
  import from it.
- Fill in `.github/pull_request_template.md` for every pull request, also when creating one through the
  API. Remove its comments.
- `tools/pr-gate` runs by itself in GitHub Actions and labels pull requests as one-way or two-way doors.
  Do not run it or set its labels by hand. Its README explains the rules.
