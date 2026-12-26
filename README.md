# LoopWatch

A local-first playground for understanding coding-agent sessions and improving the next run.

## Requirements

[Bun](https://bun.sh) 1.5 or later (the version CI uses is in `.bun-version`). Node.js is not needed.

## Status

LoopWatch is becoming a transcript viewer: a web page that opens Claude Code transcripts in the browser,
without a server. Drop your transcripts on the page, or choose them with the button. They are `.jsonl`
files in `~/.claude/projects`, which is a hidden folder. They stay in the browser's memory, so a refresh
clears them. Without transcripts at hand, look at the example at `/example`. The pages no longer show live
sessions. To follow live sessions, use the last version that did, and its README:

```bash
git checkout local-capture
```

The server is still here until it is removed. It stores sessions, but no page shows them.

## Develop

```bash
bun install
bun run dev:fixtures
```

Then open <http://127.0.0.1:5173>. It opens the invented sessions from `packages/fixtures` in the web app
itself, and the page says "Mock data". The app reloads when you change the code.

`bun run dev` starts the web app without any sessions, and the server. For files to open there, write the
example session with `bun run write-example <folder>`.

To send the server a session event by event, start it without any and replay one:

```bash
bun run dev:replay
bun run replay clean-run --delay 1   # in another terminal
```

`--delay` is in seconds. Without it, all events are sent at once. The session is moved in time so that it
ends now. `bun run replay` lists the sessions. Replaying one again adds nothing. A replay is refused when the server stores your own sessions.

```bash
bun run check
```

`check` runs lint and formatting (Biome), typechecking and tests (`bun test`, run in each workspace). CI runs the same command.
`bun run format` fixes formatting and safe lint issues. To run only the tests, use `bun run test`;
plain `bun test` at the root does not give the web tests a DOM.

## Publish

The Pages workflow builds the web app and puts it on GitHub Pages. For now, it only runs when started by
hand. Pages serves it from `/LoopWatch/`, so it has a build of its own:

```bash
bun run --cwd apps/web build:pages
```

Pages answers an unknown address with `404.html`. That is a copy of the app, so a session's address can be
opened and reloaded. `example.html` is another copy, because sites that preview a shared link to the
example do not read the page that comes with a "not found".

## Ports

`bun run start` uses only 4600. `bun run dev` uses 4600 for the server and 5173 for the web app. All
listen on loopback only. To use others (for example for a second copy from another worktree):

```bash
LOOPWATCH_PORT=4601 bun run start
LOOPWATCH_PORT=4601 LOOPWATCH_WEB_PORT=5174 bun run dev
```

## Choose repositories

The server only stores sessions from repositories you have chosen:

```bash
bun run repos add ~/code/my-project
bun run repos list
bun run repos remove ~/code/my-project
```

Subfolders and Git worktrees are included. A submodule or another clone inside the folder is a
repository of its own, so add it separately. Removing a repository keeps what is already stored.

A session belongs to the first Git repository it is in. If it starts in a folder above a chosen
repository, all of it is stored once it moves inside. If it starts in another repository, it is never
stored.

The server stores sessions while it runs, and notices changes to the list within seconds. When it
starts, it catches up with what it missed, including sessions from before you added the repository.
Everything is in `~/.loopwatch`. Nothing is written to your repositories.

## Map stored sessions again

Events are made from stored transcript lines. After a fix in `packages/claude-code-adapter`, restart
the server and rebuild them:

```bash
bun run remap
```

## Try the transcript reader

```bash
bun run --cwd packages/claude-code-adapter follow
```

This follows your own Claude Code sessions and prints one line per record: its type, size, position
and how long it took to arrive. It never prints what was said, and it only reads. Stop it with Ctrl+C.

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
| `apps/server`                  | Local service (Bun, Hono), owns the API types |
| `apps/web`                     | Web UI (React, Vite, Tailwind, shadcn/ui)     |
| `packages/shared`              | Event schema, timeline order, session summary |
| `packages/claude-code-adapter` | Claude Code capture and event mapping         |
| `packages/fixtures`            | Invented sessions for tests and UI work       |
| `docs/decisions`               | Technical decisions                           |
