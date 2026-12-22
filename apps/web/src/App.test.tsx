// @vitest-environment happy-dom

import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { App } from "./App.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows a healthy server", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ status: "ok" }));
  render(<App />);
  expect(await screen.findByText("Server is healthy")).toBeDefined();
});

it.each([
  ["the request fails", () => Promise.reject(new Error("offline"))],
  ["the server errors", async () => new Response("nope", { status: 500 })],
  ["the body is unexpected", async () => Response.json({})],
])("shows an unreachable server when %s", async (_, fetchStub) => {
  vi.stubGlobal("fetch", fetchStub);
  render(<App />);
  expect(await screen.findByText("Server is unreachable")).toBeDefined();
});
