import { createApp } from "./app.ts";
import type { SessionStore } from "./session-store.ts";

/** The server holds full session content, so it must never listen beyond loopback. */
export const LOOPBACK_HOST = "127.0.0.1";

export function serve(port: number, store: SessionStore) {
  return Bun.serve({
    hostname: LOOPBACK_HOST,
    port,
    fetch: createApp(store).fetch,
    // Bun's default closes a live stream that has been quiet for 10 seconds.
    idleTimeout: 0,
  });
}
