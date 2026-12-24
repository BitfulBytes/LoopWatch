import { expect, expectTypeOf, it } from "bun:test";
import type { InferRequestType, InferResponseType } from "hono/client";
import { api } from "./api.ts";

const session = api.sessions[":sessionId"];

// The compiler checks these, so `bun run typecheck` is what fails when a type is lost.
it("infers every response from the server's routes", () => {
  expectTypeOf<InferResponseType<typeof api.health.$get>>().toEqualTypeOf<{
    status: "ok";
    mockData: boolean;
  }>();

  expectTypeOf<InferResponseType<typeof api.events.$post, 200>>().toEqualTypeOf<{
    stored: number;
    duplicates: number;
    quarantined: { index: number; error: string }[];
  }>();

  expectTypeOf<InferResponseType<typeof api.sessions.$get>>().toEqualTypeOf<{
    repositories: {
      path: string;
      sessions: {
        id: string;
        status: "active" | "idle";
        startedAt: string | null;
        durationMs: number | null;
        outcome:
          | "interrupted"
          | "failed"
          | "working"
          | "ready"
          | "incomplete"
          | "tested"
          | "changed"
          | "ran-commands"
          | "answered";
        outcomeReason: string;
        outcomeDetail: string | null;
        firstPrompt: string | null;
        failedSteps: number;
        waitingMs: number | null;
        segments: { startMs: number; durationMs: number; kind: "step" | "failed" | "waited" }[];
      }[];
    }[];
  }>();

  type Page = InferResponseType<typeof session.events.$get, 200>;
  expectTypeOf<Page["hasMore"]>().toEqualTypeOf<boolean>();
  expectTypeOf<Page["events"][number]["position"]>().toEqualTypeOf<number>();
  type Prompt = Extract<Page["events"][number]["event"], { type: "prompt.submitted" }>;
  expectTypeOf<Prompt["payload"]>().toEqualTypeOf<{
    text: string;
    attachments?: ("image" | "document")[] | undefined;
  }>();
});

it("infers every stream message", () => {
  type Message = InferResponseType<typeof session.stream.$get, 200>;
  expectTypeOf<Message["position"]>().toEqualTypeOf<number>();
  type Failure = Extract<Message["event"], { type: "command.failed" }>;
  expectTypeOf<Failure["payload"]["exitCode"]>().toEqualTypeOf<number | null>();

  type ListMessage = InferResponseType<typeof api.sessions.stream.$get, 200>;
  expectTypeOf<ListMessage["type"]>().toEqualTypeOf<"all" | "changed">();
});

it("infers errors and requests", () => {
  type Failed =
    | InferResponseType<typeof api.events.$post, 400>
    | InferResponseType<typeof session.events.$get, 400 | 404>
    | InferResponseType<typeof session.stream.$get, 400 | 404>;
  expectTypeOf<Failed>().toEqualTypeOf<{ error: string }>();

  type Query = InferRequestType<typeof session.stream.$get>["query"];
  expectTypeOf<Query>().toEqualTypeOf<{ after?: string | undefined }>();
});

it("builds the stream's address for EventSource", () => {
  const path = session.stream.$path({ param: { sessionId: "a" }, query: { after: "4" } });
  expect(path as string).toBe("/api/sessions/a/stream?after=4");
});
