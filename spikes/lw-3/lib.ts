import { spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

/** All captures go here, outside the repository. They hold unredacted session content. */
export const WORK = resolve(process.env.LW_WORK ?? "/tmp/loopwatch-spike");
export const OUT = join(WORK, "out");
export const REPO = join(WORK, "repo");
export const CONFIG = join(WORK, "config");
const HERE = import.meta.dir;

export const ALL_EVENTS =
  "SessionStart Setup InstructionsLoaded UserPromptSubmit UserPromptExpansion PreToolUse PermissionRequest PermissionDenied PostToolUse PostToolUseFailure PostToolBatch Notification MessageDisplay SubagentStart SubagentStop TaskCreated TaskCompleted Stop StopFailure Interrupt CwdChanged PreCompact PostCompact PreModelSwitch PostModelSwitch Elicitation ElicitationResult SessionEnd".split(
    " ",
  );

// biome-ignore lint/suspicious/noExplicitAny: captured payloads have no fixed shape
export type Json = Record<string, any>;
export type Hook = { at: number; file: string; p: Json };

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function setup() {
  for (const d of [OUT, REPO, CONFIG, join(WORK, "home")]) mkdirSync(d, { recursive: true });
  if (!existsSync(join(REPO, ".git"))) {
    writeFileSync(join(REPO, "a.txt"), "alpha file\n");
    writeFileSync(join(REPO, "b.txt"), "beta file\n");
    await Bun.$`git init -q -b main && git add . && git -c user.name=x -c user.email=x@example.com commit -qm init`
      .cwd(REPO)
      .quiet();
  }
}

export const recorder = (dir: string) => ({
  type: "command",
  command: `${join(HERE, "record.sh")} ${dir}`,
});

export const hooksFor = (hook: Json, events = ALL_EVENTS) => ({
  hooks: Object.fromEntries(events.map((e) => [e, [{ hooks: [hook] }]])),
});

/** A clean environment: nothing of the calling session leaks in, no credentials are handled here. */
export function cleanEnv(extra: Record<string, string> = {}, config = CONFIG) {
  const keep = ["PATH", "ANTHROPIC_BASE_URL", "HTTPS_PROXY", "HTTP_PROXY", "NODE_EXTRA_CA_CERTS"];
  const env: Record<string, string> = {
    HOME: join(WORK, "home"),
    TERM: "xterm-256color",
    CLAUDE_CONFIG_DIR: config,
    NO_PROXY: `${process.env.NO_PROXY ?? ""},127.0.0.1,localhost`,
    DISABLE_AUTOUPDATER: "1",
  };
  for (const k of keep) if (process.env[k]) env[k] = process.env[k];
  return { ...env, ...extra };
}

export const otelEnv = (port: number) => ({
  CLAUDE_CODE_ENABLE_TELEMETRY: "1",
  OTEL_LOGS_EXPORTER: "otlp",
  OTEL_METRICS_EXPORTER: "none",
  OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
  OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}`,
  OTEL_LOG_USER_PROMPTS: "1",
  OTEL_LOG_TOOL_DETAILS: "1",
  OTEL_LOG_ASSISTANT_RESPONSES: "1",
});

export function otlpReceiver(port: number, out: string) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(req) {
      const body = await req.text();
      appendFileSync(out, `${JSON.stringify({ at: Date.now(), body })}\n`);
      return Response.json({});
    },
  });
}

export function otelEvents(file: string): Json[] {
  if (!existsSync(file)) return [];
  const out: Json[] = [];
  for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
    const b = JSON.parse(JSON.parse(line).body);
    for (const rl of b.resourceLogs ?? [])
      for (const sl of rl.scopeLogs)
        for (const r of sl.logRecords)
          out.push(
            Object.fromEntries(
              r.attributes.map((a: Json) => [a.key, Object.values(a.value)[0]] as const),
            ),
          );
  }
  return out;
}

type RunOpts = {
  args?: string[];
  model?: string;
  settings?: Json;
  env?: Record<string, string>;
  cwd?: string;
  config?: string;
  bin?: string;
  signal?: { after: string; delayMs: number; name: NodeJS.Signals };
  timeoutMs?: number;
};

/** One headless run. Saves settings, stdout and result next to the recorded hooks. */
export async function headless(name: string, prompt: string, o: RunOpts = {}) {
  const dir = join(OUT, name);
  const hookDir = join(dir, "hooks");
  mkdirSync(hookDir, { recursive: true });
  const settings = o.settings ?? hooksFor(recorder(hookDir));
  writeFileSync(join(dir, "settings.json"), JSON.stringify(settings, null, 2));
  const args = ["-p", prompt, "--model", o.model ?? "haiku", "--output-format", "json"];
  args.push("--settings", join(dir, "settings.json"), ...(o.args ?? []));
  const start = Date.now();
  const child = spawn(o.bin ?? "claude", args, {
    cwd: o.cwd ?? REPO,
    env: cleanEnv(o.env, o.config),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => {
    stdout += d;
  });
  child.stderr.on("data", (d) => {
    stderr += d;
  });
  const done = new Promise<{ code: number | null; sig: string | null }>((r) =>
    child.on("exit", (code, sig) => r({ code, sig })),
  );
  const killer = setTimeout(() => child.kill("SIGKILL"), o.timeoutMs ?? 150_000);
  if (o.signal) {
    const s = o.signal;
    while (!hooks(name).some((h) => h.p.hook_event_name === s.after)) {
      if (Date.now() - start > 60_000) break;
      await sleep(50);
    }
    await sleep(s.delayMs);
    child.kill(s.name);
  }
  const exit = await done;
  clearTimeout(killer);
  const ms = Date.now() - start;
  let result: Json | undefined;
  try {
    const parsed = JSON.parse(stdout.slice(stdout.search(/[[{]/)));
    result = Array.isArray(parsed) ? parsed.find((x: Json) => x.type === "result") : parsed;
  } catch {}
  writeFileSync(
    join(dir, "run.json"),
    JSON.stringify({ name, args, ms, exit, result, stderr: stderr.slice(0, 4000) }, null, 2),
  );
  return { dir, ms, exit, result, stderr };
}

export function hooks(name: string): Hook[] {
  const d = join(OUT, name, "hooks");
  if (!existsSync(d)) return [];
  return readdirSync(d)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({
      at: Number(f.split("-")[0]),
      file: join(d, f),
      p: JSON.parse(readFileSync(join(d, f), "utf8")),
    }));
}

export const lines = (file: string): Json[] =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .flatMap((l) => {
          try {
            return [JSON.parse(l)];
          } catch {
            return [{ type: "__unparseable__" }];
          }
        })
    : [];

export const seq = (name: string) =>
  hooks(name).map((h) => {
    const p = h.p;
    const tag = p.reason ?? p.source ?? p.tool_name ?? p.trigger ?? "";
    return `${p.agent_id ? "  [sub] " : ""}${p.hook_event_name}${tag ? `:${tag}` : ""}`;
  });
