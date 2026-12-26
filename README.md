# LoopWatch

A web page for understanding coding-agent sessions and improving the next run. It opens Claude Code
transcripts in your browser, without a server.

**Open it at <https://bitfulbytes.github.io/LoopWatch/>.**

## Requirements

[Bun](https://bun.sh) 1.5 or later (the version CI uses is in `.bun-version`). Node.js is not needed.

## Status

Drop your transcripts on the page, or choose them with the button. They are `.jsonl` files in
`~/.claude/projects`, which is a hidden folder. They stay in the browser's memory, so a refresh clears them.
Without transcripts at hand, look at the example at `/example`.

LoopWatch used to follow live sessions, with a server and a database. That version is still there, with its
own README:

```bash
git checkout local-capture
```

Without that version, nothing uses its data in `~/.loopwatch`, so you can delete that folder.

## Develop

```bash
bun install
bun run dev:fixtures
```

Then open <http://127.0.0.1:5173>. It opens the invented sessions from `packages/fixtures` in the web app
itself, and the page says "Mock data". The app reloads when you change the code.

`bun run dev` starts it without any sessions. For files to open there, write the example session with
`bun run write-example <folder>`. Both listen on loopback only. To run a second copy, for example from
another worktree, give it another port: `bun run dev --port 5174`.

```bash
bun run check
```

`check` runs lint and formatting (Biome), typechecking and tests (`bun test`, run in each workspace). CI runs the same command.
`bun run format` fixes formatting and safe lint issues. To run only the tests, use `bun run test`;
plain `bun test` at the root does not give the web tests a DOM.

## Publish

The Pages workflow builds the web app and puts it on GitHub Pages after every merge to `main`. Pages serves it from `/LoopWatch/`, so it has a build of its own:

```bash
bun run --cwd apps/web build:pages
```

Pages answers an unknown address with `404.html`. That is a copy of the app, so a session's address can be
opened and reloaded. `example.html` is another copy, because sites that preview a shared link to the
example do not read the page that comes with a "not found".

Builds have a content security policy (`apps/web/content-security-policy.ts`). It stops the page from
loading anything from other sites or sending anything to them. Development has no policy, so check a build
after adding something that loads files or runs code in a new way.

## Check that transcripts are understood

```bash
bun run check-transcripts            # your own sessions
bun run check-transcripts ~/samples  # any folder with transcripts
```

This lists what is in the transcripts that LoopWatch does not know, and calls, results and subagents that
do not match. It only reads, and it prints names from the transcript format, counts, versions and
positions, never what was said. A problem is not always a bug: a session that is still running has calls
without a result.

What is worth showing needs a mapper. Add the rest to `packages/claude-code-adapter/src/mapping/shapes.ts`.
Never commit the transcripts. Write an invented line for the test instead.

## Change the example session

`packages/fixtures/src/example-transcript` writes an invented session as real transcript files, for people
who have none at hand. The landing page shows it. The story is in its `index.ts`. To see what a change
gives, write the files to a folder and check them:

```bash
bun run write-example /tmp/example
bun run check-transcripts /tmp/example
```

## Layout

| Path                           | Contents                                      |
| ------------------------------ | --------------------------------------------- |
| `apps/web`                     | Web UI (React, Vite, Tailwind, shadcn/ui)     |
| `packages/shared`              | Event schema, timeline order, session summary |
| `packages/claude-code-adapter` | Reads transcripts and maps them to events     |
| `packages/fixtures`            | Invented sessions for tests and UI work       |
| `docs/decisions`               | Technical decisions                           |
