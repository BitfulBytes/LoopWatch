import type { Api } from "@loopwatch/server/api";
import { hc } from "hono/client";

/** Every request goes through this client. Its types come from the server's routes. */
export const api = hc<Api>("/").api;
