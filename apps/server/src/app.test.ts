import { expect, it } from "bun:test";
import { HEALTH_PATH } from "@loopwatch/shared";
import { createApp } from "./app.ts";

it("reports health", async () => {
  const response = await createApp().request(HEALTH_PATH);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});
