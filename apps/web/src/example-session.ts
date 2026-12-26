import { openTranscripts } from "@loopwatch/claude-code-adapter/opening";
import { exampleTranscript } from "@loopwatch/fixtures/example-transcript";
import type { AgentEvent } from "@loopwatch/shared";
import { sessionTitle } from "@loopwatch/shared/session-title";

interface ExampleSession {
  title: string;
  events: readonly AgentEvent[];
}

let example: ExampleSession | undefined;

/**
 * The invented session that anyone can look at. It is read from its files like anyone's own, but kept apart
 * from the sessions that are open.
 */
export function exampleSession(): ExampleSession {
  example ??= readExample();
  return example;
}

function readExample(): ExampleSession {
  const encoder = new TextEncoder();
  const files = exampleTranscript
    .filter(({ path }) => path.endsWith(".jsonl"))
    .map(({ path, text }) => ({ path, bytes: encoder.encode(text) }));
  const [events = []] = openTranscripts(files).events.values();
  return { title: sessionTitle(events) ?? "Example session", events };
}
