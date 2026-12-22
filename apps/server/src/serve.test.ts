import { expect, it } from "bun:test";
import { HEALTH_PATH } from "@loopwatch/shared";
import { serve } from "./serve.ts";

it("listens on loopback only", async () => {
  const server = serve(0);
  try {
    expect(server.hostname).toBe("127.0.0.1");
    const response = await fetch(new URL(HEALTH_PATH, server.url));
    expect(response.status).toBe(200);
  } finally {
    await server.stop(true);
  }
});
