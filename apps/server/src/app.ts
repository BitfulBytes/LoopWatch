import { HEALTH_PATH, type HealthResponse } from "@loopwatch/shared";
import { Hono } from "hono";

export function createApp() {
  const app = new Hono();

  app.get(HEALTH_PATH, (c) => c.json<HealthResponse>({ status: "ok" }));

  return app;
}
