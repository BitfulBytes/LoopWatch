import { Glob } from "bun";
import type { createApp } from "./app.ts";

/** Vite puts a hash of the content in these names, so a name never gets other content. */
const HASHED = "/assets/";

/**
 * Serves the built web app from `folder` next to the API. Every other address gets the page itself,
 * whose router then shows the session or "Not found".
 *
 * The files are read once, so a new build does not mix with the version that is running, and only
 * files that were in the folder can ever be served.
 */
export async function addWebApp(app: ReturnType<typeof createApp>, folder: string): Promise<void> {
  const files = new Map<string, Blob>();
  for await (const path of new Glob("**/*").scan(folder)) {
    const file = Bun.file(`${folder}/${path}`);
    files.set(`/${path}`, new Blob([await file.bytes()], { type: file.type }));
  }
  const page = files.get("/index.html");
  if (!page) throw new Error(`There is no built web app in ${folder}`);

  app.get("*", (c) => {
    const { path } = c.req;
    if (path === "/api" || path.startsWith("/api/")) return c.notFound();

    const file = files.get(path);
    if (path.startsWith(HASHED)) {
      if (!file) return c.notFound();
      return respond(file, "public, max-age=31536000, immutable");
    }
    // The browser must ask again, or it would keep showing the version before an update.
    return respond(file ?? page, "no-cache");
  });
}

function respond(content: Blob, cacheControl: string): Response {
  return new Response(content, { headers: { "Cache-Control": cacheControl } });
}
