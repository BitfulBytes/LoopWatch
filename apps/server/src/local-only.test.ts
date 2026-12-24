import { expect, it } from "bun:test";
import { createApp } from "./app.ts";
import { MemorySessionStore } from "./memory-session-store.ts";
import { samplePrompt } from "./sample-event.ts";

const LOCAL = "http://127.0.0.1:4600";

async function post(headers: Record<string, string>, base = LOCAL) {
  const store = new MemorySessionStore();
  const response = await createApp(store).request(`${base}/api/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ events: [samplePrompt("a", 1)] }),
  });
  return { status: response.status, stored: store.hasSession("a") };
}

const accepted = { status: 200, stored: true };
const rejected = { status: 403, stored: false };

it("accepts changes from programs and from its own pages", async () => {
  expect(await post({})).toEqual(accepted);
  expect(await post({ Origin: LOCAL })).toEqual(accepted);
  // The web app's development server is on another port and passes the headers on.
  const proxied = { Origin: "http://127.0.0.1:5173", "Sec-Fetch-Site": "same-origin" };
  expect(await post(proxied)).toEqual(accepted);
});

it("rejects changes from other origins, also from other local ports", async () => {
  expect(await post({ Origin: "https://example.com" })).toEqual(rejected);
  expect(await post({ Origin: "null" })).toEqual(rejected);
  expect(await post({ Origin: "http://127.0.0.1:3000" })).toEqual(rejected);
  expect(await post({ "Sec-Fetch-Site": "cross-site" })).toEqual(rejected);
  expect(await post({ "Sec-Fetch-Site": "same-site" })).toEqual(rejected);
});

it("rejects every request for a host name that is not local", async () => {
  const rebound = "http://example.com:4600";
  const sameOrigin = { Origin: rebound, "Sec-Fetch-Site": "same-origin" };
  expect(await post(sameOrigin, rebound)).toEqual(rejected);
  expect((await createApp().request(`${rebound}/api/sessions`)).status).toBe(403);
  for (const host of ["localhost", "[::1]"]) {
    expect((await createApp().request(`http://${host}:4600/api/sessions`)).status).toBe(200);
  }
});
