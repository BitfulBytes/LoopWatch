import { afterEach, beforeEach, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app.ts";
import { addWebApp } from "./web-app.ts";

const PAGE = "<!doctype html><title>LoopWatch</title>";

let temp: string;
let folder: string;

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), "loopwatch-web-"));
  folder = join(temp, "dist");
  mkdirSync(join(folder, "assets"), { recursive: true });
  writeFileSync(join(folder, "index.html"), PAGE);
  writeFileSync(join(folder, "assets", "index-abc.js"), "start()");
  writeFileSync(join(temp, "private.txt"), "private");
});

afterEach(() => rmSync(temp, { recursive: true, force: true }));

async function setup() {
  const app = createApp();
  await addWebApp(app, folder);
  return async (path: string, base = "http://127.0.0.1:4600") => {
    const response = await app.request(`${base}${path}`);
    return {
      status: response.status,
      type: response.headers.get("Content-Type"),
      cache: response.headers.get("Cache-Control"),
      text: await response.text(),
    };
  };
}

it("serves the page at every address of the web app", async () => {
  const get = await setup();
  for (const path of ["/", "/sessions/a", "/sessions/a%2Fb%3Fc", "/sessions/v1.2", "/nope"]) {
    const response = await get(path);
    expect(response).toMatchObject({ status: 200, cache: "no-cache", text: PAGE });
    expect(response.type).toStartWith("text/html");
  }
});

it("serves the built files, and does not answer a missing one with the page", async () => {
  const get = await setup();
  const script = await get("/assets/index-abc.js");
  expect(script).toMatchObject({ status: 200, text: "start()" });
  expect(script.type).toStartWith("text/javascript");
  expect(script.cache).toContain("immutable");
  expect((await get("/assets/index-old.js")).status).toBe(404);
});

it("leaves the API as it is", async () => {
  const get = await setup();
  expect(JSON.parse((await get("/api/sessions")).text)).toEqual({ repositories: [] });
  expect((await get("/api/sessions/nope/events")).status).toBe(404);
  expect((await get("/api/nope")).status).toBe(404);
});

it("serves nothing from outside the folder, and nothing to other host names", async () => {
  const get = await setup();
  for (const path of [
    "/..%2Fprivate.txt",
    "/assets/..%2F..%2Fprivate.txt",
    "/%2e%2e/private.txt",
  ]) {
    expect((await get(path)).text).not.toContain("private");
  }
  expect((await get("/", "http://example.com:4600")).status).toBe(403);
});

it("keeps serving the version it started with after a new build", async () => {
  const get = await setup();
  rmSync(folder, { recursive: true });
  expect((await get("/")).text).toBe(PAGE);
  expect((await get("/assets/index-abc.js")).text).toBe("start()");
});

it("refuses a folder without a built web app", async () => {
  rmSync(join(folder, "index.html"));
  expect(addWebApp(createApp(), folder)).rejects.toThrow("no built web app");
});
