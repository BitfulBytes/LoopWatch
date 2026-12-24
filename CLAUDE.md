# LoopWatch

See `README.md` for commands and layout.

- Use Bun for everything: `bun add`, `bun run`, `bunx`. No npm, pnpm or Node-only tooling.
- Run `bun run check` before committing.
- Needs Bun 1.5 or later.
- Tests use `bun:test`. Run them with `bun run test` from the root, or `bun test` inside a workspace.
  Plain `bun test` at the root skips the per-workspace config, so web tests fail there.
- Only `apps/web` tests get a DOM (`apps/web/bunfig.toml`). Call Testing Library's `cleanup` in
  `afterEach`.
- Build UI from shadcn components. Add them from `apps/web` with `bunx --bun shadcn@latest add <name>`.
  They land in `src/components/ui`, which Biome skips so they stay easy to update. Colours and text
  sizes come from the theme in `src/index.css`.
- Our own components go in `apps/web/src/components`, never directly in `src`. `components/ui` is only
  for shadcn. `App.tsx` stays in `src`, as the entry point.
- Import local files with their `.ts` / `.tsx` extension.
- In `apps/web`, generic helpers go in `src/lib`, not beside the component that first needed them.
- Workspaces share code through package names (`@loopwatch/shared`), not relative paths.
- The server must only listen on loopback.
- This repo is public. Never commit captured session content, secrets or personal paths.
- Fill in `.github/pull_request_template.md` for every pull request, also when creating one through the
  API. Remove its comments.
- When a pull request changes how something looks, put screenshots of the result under Evidence, and of
  the old version when there was one. Take them with `bun run dev:fixtures`, never of real sessions.
  Without a way to upload images, commit them on the branch, link them as
  `https://raw.githubusercontent.com/BitfulBytes/LoopWatch/<full commit SHA>/<path>`, and delete them in
  the next commit. The links keep working and `main` stays free of images.
- Open pull requests as drafts, and mark them ready only when everything is pushed. A ready two-way door
  can merge by itself within minutes. If `tools/pr-gate` lists problems, fix them and push again.
- `tools/pr-gate` runs by itself in GitHub Actions and labels pull requests as one-way or two-way doors.
  Do not run it or set its labels by hand. Its README explains the rules.
