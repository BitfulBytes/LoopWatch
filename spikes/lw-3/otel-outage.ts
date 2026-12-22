// How long can the OpenTelemetry receiver be down before events are lost?
// The receiver starts N seconds after the session does; the session outlives it by about 8 s.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { headless, hooks, OUT, otelEnv, otelEvents, otlpReceiver, setup, sleep } from "./lib.ts";

await setup();
const rows = await Promise.all(
  [3, 8, 12, 14, 16, 20, 30, 40].flatMap((down, i) =>
    [1, 2].map(async (n) => {
      const id = `otel-outage-${down}s-${n}`;
      const file = join(OUT, `${id}.otlp.jsonl`);
      const port = 4400 + i * 10 + n;
      if (!existsSync(join(OUT, id, "run.json"))) {
        const start = Date.now();
        const run = headless(
          id,
          `Run the Bash command 'sleep ${down + 6}' in the foreground with a timeout of 120000 ms, then reply done.`,
          { env: otelEnv(port), args: ["--allowedTools", "Bash(sleep:*)"] },
        );
        await sleep(down * 1000 - (Date.now() - start));
        const up = Date.now();
        const r = otlpReceiver(port, file);
        await run;
        await sleep(500);
        r.stop(true);
        writeFileSync(join(OUT, id, "up.json"), JSON.stringify({ up }));
      }
      const { up } = await Bun.file(join(OUT, id, "up.json")).json();
      const ev = otelEvents(file);
      const before = ev.filter((e) => Date.parse(e["event.timestamp"]) < up);
      return {
        downSeconds: down,
        run: n,
        hookEvents: hooks(id).length,
        promptArrived: ev.some((e) => e["event.name"] === "user_prompt"),
        eventsFromOutageThatArrived: before.length,
        firstSequence: Math.min(...ev.map((e) => Number(e["event.sequence"]))),
      };
    }),
  ),
);
writeFileSync(join(OUT, "otel-outage.json"), JSON.stringify(rows, null, 2));
console.table(rows);
