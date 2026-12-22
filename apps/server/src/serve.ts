import { createApp } from "./app.ts";

/** The server holds full session content, so it must never listen beyond loopback. */
export const LOOPBACK_HOST = "127.0.0.1";

export function serve(port: number) {
  return Bun.serve({ hostname: LOOPBACK_HOST, port, fetch: createApp().fetch });
}
