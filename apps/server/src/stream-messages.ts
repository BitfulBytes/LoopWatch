import type { Context, TypedResponse } from "hono";
import { streamSSE } from "hono/streaming";

/** The `sse` format makes the client's `json()` return `unknown`, because the body is a stream. */
type StreamResponse<Message> = Response & TypedResponse<Message, 200, "sse">;

/** Pass `id` to let a client that reconnects say where it was, as `Last-Event-ID`. */
type Send<Message> = (message: Message, id?: number) => Promise<void>;

/**
 * Sends server-sent events whose JSON data is a `Message`, and adds that type to the route. Hono's own
 * `streamSSE` loses it. The stream closes when `run` returns. `signal` aborts when the client leaves.
 */
export function streamMessages<Message>(
  c: Context,
  run: (send: Send<Message>, signal: AbortSignal) => Promise<void>,
): StreamResponse<Message> {
  const response = streamSSE(c, async (stream) => {
    const controller = new AbortController();
    stream.onAbort(() => controller.abort());
    await run(
      (message, id) => stream.writeSSE({ data: JSON.stringify(message), id: id?.toString() }),
      controller.signal,
    );
  });
  return response as StreamResponse<Message>;
}
