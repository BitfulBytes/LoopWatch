import { parseArgs } from "node:util";
import { type FixtureName, fixtures } from "@loopwatch/fixtures";
import { hc } from "hono/client";
import type { Api } from "./app.ts";
import { endingNow } from "./ending-now.ts";
import type { AppendSummary } from "./session-store.ts";

const USAGE = `Send an invented session to a running LoopWatch server. It is moved in time, so that it ends now and is
active until it has been quiet for long enough.

  bun run replay <session>                     Send all events at once
  bun run replay <session> --delay <seconds>   Wait after each new event

Sessions:
${Object.keys(fixtures)
  .map((name) => `  ${name}`)
  .join("\n")}

Start the server with: bun run dev:replay`;

const url = `http://127.0.0.1:${process.env.LOOPWATCH_PORT ?? 4600}`;
const { api } = hc<Api>(url);

async function run(args: string[]) {
  const { name, delayMs } = readArguments(args);
  await checkServer();

  const events = endingNow(fixtures[name]);
  // Without a delay everything is one batch. With one, each event arrives by itself.
  const batches = delayMs === 0 ? [events] : events.map((event) => [event]);
  let stored = 0;
  let duplicates = 0;
  for (const [index, batch] of batches.entries()) {
    const result = await send([...batch]);
    stored += result.stored;
    duplicates += result.duplicates;
    if (delayMs === 0 || result.stored === 0) continue;
    console.log(`${index + 1}/${batches.length} ${batch[0]?.type}`);
    if (index < batches.length - 1) await Bun.sleep(delayMs);
  }
  console.log(`Replayed ${name}: ${stored} new events, ${duplicates} already stored`);
}

function readArguments(args: string[]): { name: FixtureName; delayMs: number } {
  const { values, positionals } = parseArgs({
    args,
    options: { delay: { type: "string", default: "0" } },
    allowPositionals: true,
  });
  const [name, ...rest] = positionals;
  if (name === undefined || rest.length > 0) throw new Error(USAGE);
  if (!isFixture(name)) throw new Error(`There is no session "${name}".\n\n${USAGE}`);

  const seconds = values.delay.trim() === "" ? Number.NaN : Number(values.delay);
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new Error("--delay must be a number of seconds, such as 0.5");
  }
  return { name, delayMs: seconds * 1000 };
}

function isFixture(name: string): name is FixtureName {
  return Object.hasOwn(fixtures, name);
}

/** Stored events cannot be removed, so invented ones must never reach the user's own database. */
async function checkServer() {
  const response = await api.health.$get().catch(() => null);
  if (!response) {
    throw new Error(`No LoopWatch server at ${url}. Start one with: bun run dev:replay`);
  }
  if (!response.ok) throw new Error(`The server at ${url} answered ${response.status}`);
  if (!(await response.json()).mockData) {
    throw new Error(
      `The server at ${url} stores your own sessions, so nothing was sent. Stop it and start one for invented sessions with: bun run dev:replay`,
    );
  }
}

async function send(events: unknown[]): Promise<AppendSummary> {
  const response = await api.events.$post({ json: { events } });
  if (!response.ok) throw new Error(`The server rejected the events: ${await response.text()}`);
  const result = await response.json();
  const [invalid] = result.quarantined;
  if (invalid) throw new Error(`The server found an invalid event: ${invalid.error}`);
  return result;
}

try {
  await run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
