import type { MiddlewareHandler } from "hono";

const LOOPBACK_NAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Listening on loopback keeps other machines out, but not websites open in the user's browser. This
 * rejects two things:
 *
 * - Any request for another host name. A website can point its own name at 127.0.0.1, and the browser
 *   then treats this server as part of that website.
 * - A change requested by a page from another origin. Programs that are not browsers send neither
 *   header, and are allowed.
 */
export const localOnly: MiddlewareHandler = async (c, next) => {
  const { host, hostname } = new URL(c.req.url);
  if (!LOOPBACK_NAMES.has(hostname)) return c.json({ error: "Unknown host" }, 403);

  if (!READ_METHODS.has(c.req.method)) {
    // Compares what the browser saw, so it also holds behind the web app's development proxy.
    const site = c.req.header("Sec-Fetch-Site");
    const origin = c.req.header("Origin");
    const sameOrigin = site ? site === "same-origin" : !origin || origin === `http://${host}`;
    if (!sameOrigin) return c.json({ error: "Cross-origin request" }, 403);
  }
  await next();
};
