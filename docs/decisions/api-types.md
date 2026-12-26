# API types come from the server's routes

**Status:** accepted (LW-9), December 2026. Since LW-79 the web app no longer uses the API. It shows
sessions from its own memory, with types from `packages/shared`. This still describes the server until it is removed.
**Tested with:** Hono 5.0.5, TypeScript 7.1.2 and the [event schema](event-schema.md), in a throwaway prototype.

## Decision

The server owns the API types. The web app infers them from the server's routes with
[Hono RPC](https://hono.dev/guides/rpc), so nobody writes or copies a response type.

```mermaid
flowchart LR
  S[packages/shared<br>event schema] --> A[claude-code-adapter<br>creates events]
  S --> R[apps/server<br>validates events, defines routes]
  R -.->|types only| W[apps/web<br>typed client]
```

## Options compared

|                            | Server owns the types | Live stream                 | Cost                              |
| -------------------------- | --------------------- | --------------------------- | --------------------------------- |
| **Hono RPC**               | Yes                   | Typed with a small helper   | A request validator               |
| tRPC                       | Yes                   | Typed, with resume built in | A second routing layer on Hono    |
| oRPC                       | Yes                   | Typed, with resume support  | The same, and version 2 is a beta |
| Types in `packages/shared` | No                    | Written by hand             | Types can drift from the routes   |

tRPC handles streams best, but one stream does not justify a second API framework.

## Rules

### 1. The web app imports only types from the server

`apps/server` exports its API type under a `types` condition only. Importing server code from the web
app then fails the build:

```json
"exports": { "./api": { "types": "./src/api.ts" } }
```

### 2. `packages/shared` holds the event schema and what is worked out from events, not API types

The adapter creates events and the server validates them, so both need the schema. The web app gets
event types through the API.

The session summary and its types are there too, because the transcript viewer works them out in the
browser (LW-73). The web app takes those types from `packages/shared`.

### 3. Stream messages get their type from one server helper

Hono types what a route returns. `streamSSE` returns a plain `Response` and writes its messages later as
text, so their type is lost. One helper wraps it: it accepts only the declared message type and adds that
type to the route. The web app infers it like any other response, and parses the text in one place.

### 4. The stream resumes with the browser's own `EventSource`

Each stored event is sent with its `position` as the SSE `id`. After a dropped connection the browser
sends the last one back as `Last-Event-ID`, which takes priority over the cursor in the URL.

The session list has no such cursor, because it is worked out and not stored. Its stream starts with the
whole list on every connection, and then sends the sessions that changed (LW-68).

### 5. Mock data comes from the server

The routes read through a store interface. An in-memory store holding fixture sessions serves the web app
until SQLite is ready, so there is no separate mock client to keep in step.

## What we give up

- **No checks in the browser.** Types are checked when compiling, not when a response arrives. Both sides
  are built from the same commit, so we accept this.
- **Routes must exist before their types do.** A new endpoint starts as a route on the in-memory store.
- **Editors slow down as routes grow,** according to Hono's documentation. Split routes into groups if so.

**Revisit this decision if** we need many streams, or clients that are not written in TypeScript.
