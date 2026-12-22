// biome-ignore-all lint/style/noNonNullAssertion: throwaway measurement script
// Every headless scenario, repeated. Usage: bun headless.ts [name-prefix ...]
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  headless,
  hooksFor,
  OUT,
  otelEnv,
  otlpReceiver,
  recorder,
  setup,
  sleep,
  WORK,
} from "./lib.ts";

await setup();
const only = process.argv.slice(2);
const jobs: [string, () => Promise<unknown>][] = [];
const add = (name: string, n: number, f: (id: string, i: number) => Promise<unknown>) => {
  if (only.length && !only.some((o) => name.startsWith(o))) return;
  for (let i = 1; i <= n; i++) jobs.push([`${name}-${i}`, () => f(`${name}-${i}`, i)]);
};
const SIX = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop", "SessionEnd"];
const ECHO = "Run the Bash command 'echo hi' once, then reply done.";
const allowEcho = ["--allowedTools", "Bash(echo:*)"];

const rx = otlpReceiver(4318, join(OUT, "otlp.jsonl"));
const otel = otelEnv(4318);

add("basic", 3, (id) =>
  headless(
    id,
    "Do these in order. 1) In one response, issue two parallel Read calls for a.txt and b.txt. 2) Run the Bash command 'cat missing-file.txt' (it fails; do not retry). 3) Launch one general-purpose subagent with the Agent tool with run_in_background false, asking it to first write one short sentence about what it will do, then read a.txt, then report its contents. 4) Reply done.",
    { env: otel, args: ["--allowedTools", "Read,Bash(cat:*),Agent"] },
  ),
);
add("parallel", 3, (id, i) =>
  headless(
    id,
    "In ONE single response launch TWO general-purpose subagents with the Agent tool (two tool calls in the same message, run_in_background false): the first runs the Bash command 'sleep 3 && echo alpha', the second runs 'sleep 1 && echo beta'. After both return, in one single response run TWO Bash calls in parallel: 'sleep 2 && echo c' and 'sleep 1 && echo d'. Then reply done.",
    {
      env: otel,
      model: i === 1 ? "sonnet" : "haiku",
      args: ["--allowedTools", "Agent,Bash(sleep:*),Bash(echo:*)"],
    },
  ),
);
add("nested", 2, (id) =>
  headless(
    id,
    "Launch one general-purpose subagent (Agent tool, run_in_background false) and tell it: 'Launch one general-purpose subagent yourself with the Agent tool, run_in_background false, that reads a.txt and reports it, then report what it said.' Then reply done.",
    { env: otel, args: ["--allowedTools", "Agent,Read"] },
  ),
);
add("denied", 5, (id) =>
  headless(
    id,
    "Run the Bash command: curl -s http://127.0.0.1:1/ . If it is denied try nothing else; reply denied.",
  ),
);
add("bigoutput", 3, (id) =>
  headless(id, "Run exactly this one Bash command: seq 1 40000  . Then reply done.", {
    args: ["--allowedTools", "Bash(seq:*)"],
  }),
);
add("edits", 3, async (id) => {
  const cwd = join(WORK, `repo-${id}`);
  rmSync(cwd, { recursive: true, force: true });
  mkdirSync(cwd, { recursive: true });
  await Bun.$`git init -q -b feature/edits`.cwd(cwd);
  return headless(
    id,
    "1) Use Write to create c.txt containing 'one'. 2) Use Edit to change 'one' to 'two' in c.txt. 3) Run the Bash command: echo three >> c.txt  4) Reply done.",
    { cwd, args: ["--permission-mode", "bypassPermissions"], env: { IS_SANDBOX: "1" } },
  );
});
add("resume", 3, async (id) => {
  const a = await headless(`${id}a`, "Remember the word mango. Reply ok.");
  const sid = a.result?.session_id;
  await headless(`${id}b`, "Which word? Reply with it.", { args: ["--resume", sid] });
  await headless(`${id}c`, "Reply ok.", { args: ["--resume", sid, "--fork-session"] });
});
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGKILL"] as const)
  add(`tool-${sig}`, 3, (id) =>
    headless(id, "Run the Bash command 'sleep 25' in the foreground, then reply done.", {
      args: ["--allowedTools", "Bash(sleep:*)"],
      signal: { after: "PreToolUse", delayMs: 2000, name: sig },
    }),
  );
for (const sig of ["SIGTERM", "SIGKILL"] as const)
  add(`text-${sig}`, 2, (id) =>
    headless(id, "Write a 1500 word story about a fish. Start immediately.", {
      signal: { after: "UserPromptSubmit", delayMs: 4000, name: sig },
    }),
  );
add("thinking", 2, (id) =>
  headless(
    id,
    "Think hard step by step before answering: how many positive integers below 1000 are divisible by 3 or 7 but not by both? Reply with the number only.",
    { model: "sonnet", env: otel },
  ),
);
add("mcp", 2, (id) => {
  const cfg = join(WORK, "mcp.json");
  writeFileSync(
    cfg,
    JSON.stringify({
      mcpServers: { echo: { command: "bun", args: [join(import.meta.dir, "mcp-echo.ts")] } },
    }),
  );
  return headless(id, "Call the echo MCP tool with text 'ping', then reply done.", {
    args: ["--mcp-config", cfg, "--allowedTools", "mcp__echo__echo"],
  });
});
add("apierror", 2, async (id, i) => {
  const fake = Bun.serve({
    hostname: "127.0.0.1",
    port: 4770 + i,
    fetch: () =>
      Response.json(
        { type: "error", error: { type: "invalid_request_error", message: "simulated failure" } },
        { status: 400 },
      ),
  });
  await headless(id, "hi", { env: { ANTHROPIC_BASE_URL: `http://127.0.0.1:${4770 + i}` } });
  fake.stop(true);
});
add("nopersist-flag", 1, (id) =>
  headless(id, ECHO, { args: [...allowEcho, "--no-session-persistence"] }),
);
add("nopersist-env", 1, (id) =>
  headless(id, ECHO, { args: allowEcho, env: { CLAUDE_CODE_SKIP_PROMPT_HISTORY: "1" } }),
);

// Hook destinations. The recorder is the thing under test here, so only six events are registered.
const dest = (id: string) => {
  const d = join(OUT, id, "hooks");
  mkdirSync(d, { recursive: true });
  return recorder(d).command;
};
add("async-slow", 3, (id) =>
  headless(id, ECHO, {
    args: allowEcho,
    settings: hooksFor({ type: "command", async: true, command: `sleep 2; ${dest(id)}` }, SIX),
  }).then(() => sleep(4000)),
);
add("async-fast", 10, (id) =>
  headless(id, ECHO, {
    args: allowEcho,
    settings: hooksFor({ type: "command", async: true, command: dest(id) }, SIX),
  }).then(() => sleep(2000)),
);
add("http-down", 2, (id) =>
  headless(id, ECHO, {
    args: allowEcho,
    settings: hooksFor({ type: "http", url: "http://127.0.0.1:4999/hook" }, SIX),
  }),
);
add("otel-late", 3, async (id, i) => {
  const port = 4330 + i;
  const file = join(OUT, `${id}.otlp.jsonl`);
  const run = headless(id, "Run the Bash command 'sleep 20' in the foreground, then reply done.", {
    env: otelEnv(port),
    args: ["--allowedTools", "Bash(sleep:*)"],
  });
  await sleep(12_000);
  const late = otlpReceiver(port, file);
  await run;
  await sleep(1000);
  late.stop(true);
});
add("otel-repo-local", 2, async (id, i) => {
  const cwd = join(WORK, `repo-${id}`);
  mkdirSync(join(cwd, ".claude"), { recursive: true });
  const env = otelEnv(4350 + i);
  writeFileSync(join(cwd, ".claude/settings.local.json"), JSON.stringify({ env }));
  const r = otlpReceiver(4350 + i, join(OUT, `${id}.otlp.jsonl`));
  await headless(id, "Reply ok.", { cwd });
  await sleep(1000);
  r.stop(true);
});

let next = 0;
const width = Number(process.env.LW_WIDTH ?? 4);
await Promise.all(
  Array.from({ length: width }, async () => {
    while (next < jobs.length) {
      const [name, f] = jobs[next++]!;
      if (existsSync(join(OUT, name, "run.json"))) continue;
      await f().catch((e) => console.log("FAILED", name, e.message));
      console.log("ran", name);
    }
  }),
);

// Timing runs go last and alone, so other sessions do not slow them down.
if (!only.length || only.includes("timing"))
  for (const [kind, hook] of [
    ["none", null],
    ["recorder", "rec"],
    ["slow2s", "sleep 2"],
  ] as const)
    for (let i = 1; i <= (kind === "slow2s" ? 2 : 5); i++) {
      const id = `timing-${kind}-${i}`;
      if (existsSync(join(OUT, id, "run.json"))) continue;
      const settings = hook
        ? hooksFor({ type: "command", command: hook === "rec" ? dest(id) : hook }, SIX)
        : {};
      await headless(id, ECHO, { args: allowEcho, settings });
      console.log("ran", id);
    }
await sleep(6000);
rx.stop(true);
