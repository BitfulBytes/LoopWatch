# LoopWatch opens transcripts in the browser

**Status:** accepted (LW-81), December 2026. Replaces the decisions on [capture](capture.md) and
[API types](api-types.md).

## Decision

LoopWatch is a static web page. You give it transcript files, and it reads them in the browser. There is no
server, no database and no live capture.

```mermaid
flowchart LR
  F[Transcript files] -->|chosen by the user| O[claude-code-adapter<br>openTranscripts]
  O -->|events and summaries| M[Memory of the page]
  M --> UI[Session list and timeline]
```

## Why

- **Nothing to install.** Anybody can look at a session, or at the example, from a link.
- **It costs nothing to run.** GitHub Pages serves the files.
- **Transcripts stay private.** They are never uploaded, because there is nothing to upload them to.
- **Less to maintain.** Following files, storing them, streaming changes and mapping stored lines again took
  about 4,700 lines, and none of them help to understand a session that has ended.

## Rules

- What is in a transcript stays in the memory of the page. It is not sent anywhere or saved, also not in the
  browser's storage. A refresh clears it.
- Code that the page uses to read transcripts cannot use Bun or Node. `tsconfig.browser.json` in
  `packages/claude-code-adapter` checks that.
- Types that packages share are in `packages/shared`.
- Files are mapped again each time they are opened, so events are never migrated.

## What we give up

- **Live sessions.** A transcript is a snapshot. To see more of a running session, open its file again.
- **Your sessions in one place.** You choose the files each time, until sessions can be kept in the browser.
- **Git.** A browser cannot run it, so worktrees and subfolders of a repository are listed separately.

The last version with live capture is tagged `local-capture`.

**Revisit this decision if** following a session while it runs becomes important.
