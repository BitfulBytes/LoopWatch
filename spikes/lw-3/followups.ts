// biome-ignore-all lint/style/noNonNullAssertion: throwaway measurement script
// Follow-up questions raised by the first results. All parts run at once.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALL_EVENTS,
  headless,
  hooks,
  hooksFor,
  lines,
  OUT,
  recorder,
  setup,
  sleep,
  WORK,
} from "./lib.ts";

await setup();
const root = process.env.LW_VERSIONS;
const ECHO = "Run the Bash command 'echo hi' once, then reply done.";
const allow = ["--allowedTools", "Bash(echo:*),Read"];
const dirFor = (id: string) => {
  const d = join(OUT, id, "hooks");
  mkdirSync(d, { recursive: true });
  return recorder(d);
};
const save = (name: string, v: unknown) => {
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(v, null, 2));
  console.log(name, JSON.stringify(v));
};

/** Does one event name the installed version does not know switch off every hook? */
async function unknownEvent() {
  const core = [
    "SessionStart",
    "UserPromptSubmit",
    "PreToolUse",
    "PostToolUse",
    "Stop",
    "SessionEnd",
  ];
  const cases: [string, string[]][] = [
    ["core", core],
    ["core+made-up", [...core, "NotARealEvent"]],
    ["core+MessageDisplay", [...core, "MessageDisplay"]],
    ["core+Interrupt", [...core, "Interrupt"]],
  ];
  const targets = root ? ["2.1.87", "2.1.141", "2.1.355"] : ["installed"];
  const out = await Promise.all(
    targets.flatMap((v) =>
      cases.map(async ([label, events]) => {
        const id = `unknown-${v}-${label}`;
        await headless(id, ECHO, {
          args: allow,
          model: "claude-haiku-5-5",
          settings: hooksFor(dirFor(id), events),
          bin: root ? join(root, v, "node_modules/.bin/claude") : undefined,
          config: join(WORK, "config-unknown", id),
        });
        return { version: v, registered: label, hooksRecorded: hooks(id).length };
      }),
    ),
  );
  save("unknown-event", out);
}

/** If we tail the transcript instead of using hooks, how late is each record? */
async function tail() {
  const all: number[] = [];
  await Promise.all(
    [1, 2, 3].map(async (i) => {
      const id = `tail-${i}`;
      const seen = new Map<string, number>();
      let on = true;
      const poll = (async () => {
        while (on) {
          const f = hooks(id)[0]?.p.transcript_path;
          if (f && existsSync(f))
            for (const l of lines(f)) if (l.uuid && !seen.has(l.uuid)) seen.set(l.uuid, Date.now());
          await sleep(10);
        }
      })();
      await headless(
        id,
        "Read a.txt, then b.txt, then run 'echo hi' with Bash, one at a time. Then reply done.",
        {
          args: allow,
          settings: hooksFor(dirFor(id), ALL_EVENTS),
        },
      );
      await sleep(300);
      on = false;
      await poll;
      const f = hooks(id)[0]!.p.transcript_path;
      for (const l of lines(f))
        if ((l.type === "assistant" || l.type === "user") && seen.has(l.uuid))
          all.push(seen.get(l.uuid)! - Date.parse(l.timestamp));
    }),
  );
  all.sort((a, b) => a - b);
  save("tail-latency", {
    records: all.length,
    medianMs: all[all.length >> 1],
    p95Ms: all[Math.floor(all.length * 0.95)],
    maxMs: all.at(-1),
  });
}

/** Is thinking available anywhere if we ask for summaries? */
async function thinking() {
  const q =
    "Think carefully first. A farmer has 17 sheep; all but 9 run away, then he buys twice as many as remain, then sells a third of the total. How many are left? Check your answer two ways, then reply with the number only.";
  const count = (id: string) => {
    const b = lines(hooks(id)[0]!.p.transcript_path).flatMap((l) =>
      Array.isArray(l.message?.content) ? l.message.content : [],
    );
    const t = b.filter((x) => x.type === "thinking");
    return { blocks: t.length, withText: t.filter((x) => x.thinking).length };
  };
  const out: Record<string, unknown> = {};
  await Promise.all(
    [1, 2].flatMap((i) =>
      [false, true].map(async (on) => {
        const id = `thinking-summary-${on ? "on" : "off"}-${i}`;
        await headless(id, q, {
          model: "sonnet",
          args: ["--effort", "high"],
          settings: { ...hooksFor(dirFor(id)), ...(on ? { showThinkingSummaries: true } : {}) },
        });
        out[id] = count(id);
      }),
    ),
  );
  save("thinking-summaries", out);
}

/** Capture was never installed: is the session still recoverable? */
function backfill() {
  const rows = [1, 2, 3, 4, 5].map((i) => {
    const run = JSON.parse(readFileSync(join(OUT, `timing-none-${i}`, "run.json"), "utf8"));
    const enc = join(WORK, "repo").replace(/[^A-Za-z0-9]/g, "-");
    const f = join(WORK, "config/projects", enc, `${run.result.session_id}.jsonl`);
    return existsSync(f) && lines(f).some((l) => l.message?.content?.[0]?.type === "tool_result");
  });
  save("backfill", { sessionsWithoutHooks: rows.length, recoverable: rows.filter(Boolean).length });
}

/** Can a SessionEnd hook copy a large transcript inside its 1.5 second budget? */
async function copyCost() {
  const src = join(WORK, "big.bin");
  writeFileSync(src, Buffer.alloc(100 * 1024 * 1024, 65));
  const t = performance.now();
  await Bun.$`cp ${src} ${src}.copy`;
  save("copy-cost", { sizeMB: 100, ms: Math.round(performance.now() - t) });
  await Bun.$`rm ${src} ${src}.copy`;
}
backfill();
await Promise.all([unknownEvent(), tail(), thinking()]);
await copyCost();
