// biome-ignore-all lint/style/noNonNullAssertion: throwaway measurement script
// Runs one identical session on each installed Claude Code version and applies the same reader.
// Install first: <LW_VERSIONS>/<version>/node_modules/.bin/claude
// Usage: LW_VERSIONS=dir bun versions.ts
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { headless, hooks, type Json, OUT, setup, WORK } from "./lib.ts";
import { rebuild } from "./transcript.ts";

await setup();
const root = process.env.LW_VERSIONS!;
const cmp = (a: string, b: string) => Bun.semver.order(a, b);
const versions = readdirSync(root)
  .filter((v) => /^\d/.test(v))
  .sort(cmp);
const findTranscripts = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true })
        .map(String)
        .filter((f) => f.endsWith(".jsonl") && !f.includes("agent-"))
        .map((f) => join(dir, f))
    : [];
const rows: Json[] = [];
async function one(v: string) {
  const config = join(WORK, "config-versions", v);
  const cwd = join(WORK, "repo-versions", v);
  mkdirSync(config, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  await Bun.$`git init -q -b main && echo alpha > a.txt`.cwd(cwd).quiet();
  const id = `version-${v}`;
  if (!existsSync(join(OUT, id, "run.json")))
    await headless(
      id,
      "Do these in order. 1) Read a.txt with the Read tool. 2) Run the Bash command 'cat missing-file.txt' (it fails; do not retry). 3) Launch one general-purpose subagent, in the foreground, that must first write one short sentence about its plan, then run the Bash command 'echo beta', then report. 4) Reply done.",
      {
        bin: join(root, v, "node_modules/.bin/claude"),
        config,
        cwd,
        model: "claude-haiku-5-5",
        args: ["--allowedTools", "Read,Bash(cat:*),Bash(echo:*),Task,Agent"],
        timeoutMs: 50_000,
      },
    );
  const run = await Bun.file(join(OUT, id, "run.json")).json();
  const t = findTranscripts(join(config, "projects"))[0];
  const r = t ? rebuild(t) : undefined;
  const h = hooks(id);
  // modelUsage covers subagents too; result.usage is the main agent only.
  const reported = (Object.values(run.result?.modelUsage ?? {}) as Json[]).reduce(
    (a: number, m: Json) => a + m.outputTokens,
    0,
  );
  rows.push({
    version: v,
    ok: run.exit.code === 0,
    error: run.exit.code === 0 ? undefined : (run.stderr || run.result?.result || "").slice(0, 160),
    hookEvents: [...new Set(h.map((x) => x.p.hook_event_name))],
    transcript: Boolean(t),
    calls: r?.calls.length,
    callsWithResult: r?.calls.filter((c) => c.resultAt).length,
    failures: r?.calls.filter((c) => c.isError).length,
    timestamps: r && r.withTimestamp === r.messages,
    branch: r && r.branches.size === 1,
    versionField: r?.versions.has(v),
    outputTokens: r?.tokens.output,
    reportedOutputTokens: reported,
    subagentFiles: r?.agents.length,
    subagentLinked: r?.agents.filter((a) => a.launchedBy).length,
    subagentTexts: r?.subagentTexts,
    decisions: r?.calls.filter((c) => c.decision).length,
    cost: r?.costUSD !== undefined,
    recordTypes: r && Object.keys(r.recordTypes),
  });
}
let i = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (i < versions.length) await one(versions[i++]!);
  }),
);
rows.sort((a, b) => cmp(a.version, b.version));
writeFileSync(join(OUT, "versions.json"), JSON.stringify(rows, null, 2));
for (const r of rows) console.log(JSON.stringify(r));
