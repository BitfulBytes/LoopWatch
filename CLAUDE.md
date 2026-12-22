# LoopWatch

See `README.md` for commands and layout.

- Use Bun for everything: `bun add`, `bun run`, `bunx`. No npm, pnpm or Node-only tooling.
- Run `bun run check` before committing. Use `bun run test`, never `bun test`.
- Import local files with their `.ts` / `.tsx` extension.
- Workspaces share code through package names (`@loopwatch/shared`), not relative paths.
- The server must only listen on loopback.
- This repo is public. Never commit captured session content, secrets or personal paths.
