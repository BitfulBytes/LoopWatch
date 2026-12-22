# LoopWatch

See `README.md` for commands and layout.

- Use Bun for everything: `bun add`, `bun run`, `bunx`. No npm, pnpm or Node-only tooling.
- Run `bun run check` before committing.
- Needs Bun 1.5 or later: on older versions the DOM tests fail with `document is not defined`.
- Tests use `bun:test`. A test file that needs a DOM starts with `// @vitest-environment happy-dom`
  (Bun reads that comment; Vitest is not used) and calls Testing Library's `cleanup` in `afterEach`.
- Import local files with their `.ts` / `.tsx` extension.
- Workspaces share code through package names (`@loopwatch/shared`), not relative paths.
- The server must only listen on loopback.
- This repo is public. Never commit captured session content, secrets or personal paths.
