// biome-ignore-all lint/style/noNonNullAssertion: throwaway measurement script
// Recomputes every claim from the raw captures in LW_WORK. Writes results/*.json (counts only, no
// session content) and prints a table. Usage: bun verify.ts
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hooks, type Json, lines, OUT } from "./lib.ts";
import { rebuild } from "./transcript.ts";

const names = readdirSync(OUT).filter((n) => existsSync(join(OUT, n, "hooks")));
const like = (p: string) =>
  names.filter((n) => new RegExp(`^${p}-\\d+$`).test(n)).sort((a, b) => a.localeCompare(b));
const json = (f: string): Json => JSON.parse(readFileSync(join(OUT, f), "utf8"));
const ev = (n: string) => hooks(n).map((h) => h.p.hook_event_name as string);
const has = (n: string, e: string) => ev(n).includes(e);
const path = (n: string): string => hooks(n)[0]!.p.transcript_path;
const book = (n: string) => rebuild(path(n));
const run = (n: string) => json(`${n}/run.json`);
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!;
const frac = (ns: string[], f: (n: string) => boolean) => `${ns.filter(f).length}/${ns.length}`;

type Claim = {
  id: string;
  topic: string;
  spike: string;
  measured: string;
  verdict: "confirmed" | "misleading" | "avoidable" | "new";
};
const claims: Claim[] = [];
const add = (
  id: string,
  topic: string,
  spike: string,
  measured: string,
  verdict: Claim["verdict"],
) => claims.push({ id, topic, spike, measured, verdict });

// --- Claims the spike made about hooks
const six = 6;
const delivered = (p: string) => like(p).reduce((a, n) => a + hooks(n).length, 0);
add(
  "async",
  "Async hooks lose events",
  "5 of 6 events lost (1 run, 2 s sleep before recording)",
  `with the 2 s sleep: ${delivered("async-slow")}/${like("async-slow").length * six} arrived; without it: ${delivered("async-fast")}/${like("async-fast").length * six} arrived`,
  "misleading",
);
const spool = json("spool.json") as unknown as Json[];
const lost = (how: string, kb: number) => {
  const r = spool.find((x) => x.how === how && x.sizeKB === kb)!;
  return `${r.unreadable}/${r.records}`;
};
add(
  "spool",
  "One shared spool file corrupts",
  "23 of 30 corrupted with `cat >>` at 400 KB; its own 30 of 30 intact result with appendFileSync was not reported",
  `unreadable with cat >>: ${lost("cat >>", 2)} at 2 KB, ${lost("cat >>", 40)} at 40 KB, ${lost("cat >>", 400)} at 400 KB. appendFileSync: ${[2, 40, 400].map((k) => lost("Bun appendFileSync", k)).join(", ")}. File + rename: ${[2, 40, 400].map((k) => lost("file + rename", k)).join(", ")}`,
  "misleading",
);
const biggest = Math.max(...names.flatMap((n) => hooks(n).map((h) => statSync(h.file).size)));
const ms = (p: string) => median(like(p).map((n) => run(n).ms));
add(
  "slow",
  "Hooks block the session",
  "2 s hook turned a 2 s run into 13 s",
  `median run: ${ms("timing-none")} ms without hooks, ${ms("timing-recorder")} ms with the recorder, ${ms("timing-slow2s")} ms with a 2 s hook`,
  "confirmed",
);
add(
  "http",
  "HTTP hook with nothing listening loses the event",
  "Observed once",
  `${frac(like("http-down"), (n) => run(n).exit.code === 0 && /ECONNREFUSED/.test(run(n).stderr))} runs finished normally and reported a refused connection`,
  "confirmed",
);
add(
  "denied",
  "A refused headless call is closed only by PostToolBatch",
  "Observed once",
  frac(
    like("denied"),
    (n) => has(n, "PostToolBatch") && !has(n, "PostToolUse") && !has(n, "PostToolUseFailure"),
  ),
  "confirmed",
);
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"])
  add(
    `sig-${s}`,
    `${s} mid-tool gives only SessionEnd`,
    "Observed once",
    frac(like(`tool-${s}`), (n) => has(n, "SessionEnd") && !has(n, "Stop") && !has(n, "Interrupt")),
    "confirmed",
  );
const killed = [...like("tool-SIGKILL"), ...like("text-SIGKILL")];
add(
  "sig-SIGKILL",
  "SIGKILL emits nothing",
  "Observed once",
  frac(killed, (n) => !has(n, "SessionEnd")),
  "confirmed",
);
add(
  "resume",
  "Resume keeps the session ID; fork gets a new one",
  "Observed once",
  `${
    [1, 2, 3].filter((i) => {
      const id = (x: string) => hooks(`resume-${i}${x}`)[0]!.p.session_id;
      return id("a") === id("b") && id("a") !== id("c");
    }).length
  }/3`,
  "confirmed",
);
const inter = (p: string) => like(`i-${p}`);
add(
  "esc",
  "Esc and No give Interrupt and no Stop",
  "Observed once each",
  frac(["esc-tool", "esc-text", "perm-esc", "perm-no"].flatMap(inter), (n) => {
    const e = ev(n);
    return e.includes("Interrupt") && !e.slice(0, e.indexOf("Interrupt")).includes("Stop");
  }),
  "confirmed",
);
add(
  "closed",
  "Terminal closed mid-turn",
  "Not tested",
  `${frac(inter("terminal-closed"), (n) => has(n, "SessionEnd") && !has(n, "Stop") && !has(n, "Interrupt"))} gave SessionEnd only, the same as a signal`,
  "new",
);
add(
  "big",
  "Large Bash output is cut to 30,000 characters in the payload",
  "Observed once",
  frac(like("bigoutput"), (n) =>
    hooks(n).some(
      (h) =>
        h.p.tool_response?.stdout?.length === 30000 &&
        existsSync(h.p.tool_response.persistedOutputPath),
    ),
  ),
  "confirmed",
);
add(
  "mcp",
  "MCP tool calls",
  "Not tested",
  `${frac(like("mcp"), (n) => hooks(n).some((h) => h.p.hook_event_name === "PostToolUse" && h.p.tool_name === "mcp__echo__echo"))} captured by hooks`,
  "new",
);

// --- OpenTelemetry
const outage = json("otel-outage.json") as unknown as Json[];
const kept = outage.filter((r) => r.promptArrived).map((r) => r.downSeconds);
const gone = outage.filter((r) => !r.promptArrived).map((r) => r.downSeconds);
add(
  "otel-down",
  "OpenTelemetry does not backfill after an outage",
  "Observed once, at a 14 s outage",
  `everything arrived after outages up to ${Math.max(...kept)} s; everything from the outage was lost at ${Math.min(...gone)} s and above (${outage.length} runs)`,
  "misleading",
);
add(
  "otel-repo",
  "Exporter settings in a repository are ignored",
  "Observed once",
  `${frac(like("otel-repo-local"), (n) => !existsSync(join(OUT, `${n}.otlp.jsonl`)))} runs sent nothing; the docs say the same`,
  "confirmed",
);

// --- What transcripts add
const withT = names.filter(
  (n) =>
    hooks(n).length &&
    existsSync(path(n)) &&
    existsSync(join(OUT, n, "run.json")) &&
    !/^(resume|version|unknown)/.test(n),
);
const reported = (n: string) => {
  const m = Object.values(run(n).result?.modelUsage ?? {}) as Json[];
  return ["inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"]
    .map((k) => m.reduce((a, x) => a + x[k], 0))
    .join();
};
const counted = withT.filter((n) => run(n).result?.modelUsage && reported(n) !== "0,0,0,0");
add(
  "t-tokens",
  "Token counts are given up",
  "Listed as a loss",
  `transcript totals equal Claude Code's own report in ${frac(counted, (n) => {
    const t = book(n).tokens;
    return [t.input, t.output, t.cacheRead, t.cacheWrite].join() === reported(n);
  })} runs`,
  "avoidable",
);
add(
  "t-cost",
  "Cost is given up",
  "Listed as a loss",
  `the transcript's own cost record equals the reported cost in ${frac(counted, (n) => Math.abs((book(n).costUSD ?? -1) - run(n).result.total_cost_usd) < 1e-9)} runs`,
  "avoidable",
);
const subs = [...like("basic"), ...like("nested"), ...inter("subagent-text")];
add(
  "t-subtext",
  "A subagent's messages before its last are given up",
  "Listed as a loss",
  `transcripts hold ${subs.reduce((a, n) => a + book(n).subagentTexts, 0)} subagent messages across ${subs.length} runs; MessageDisplay reported ${subs.reduce((a, n) => a + hooks(n).filter((h) => h.p.agent_id && h.p.hook_event_name === "MessageDisplay").length, 0)}`,
  "avoidable",
);
const allAgents = [...subs, ...like("parallel")].flatMap((n) => book(n).agents);
add(
  "t-parent",
  "A subagent's parent is unknown until later",
  "Late link through tool_response.agentId",
  `${allAgents.filter((a) => a.launchedBy).length}/${allAgents.length} subagents name their launching call in the transcript files, nested ones included`,
  "misleading",
);
add(
  "t-approve",
  "Nothing says a call was approved",
  "Listed as unavailable",
  `${frac(inter("perm-yes"), (n) => book(n).calls.some((c) => c.decision === "accept" && c.decidedBy === "user_temporary"))} approvals and ${frac([...inter("perm-no"), ...inter("perm-esc")], (n) => book(n).calls.some((c) => c.decision === "reject" && c.decidedBy === "user"))} refusals by the person are recorded as such`,
  "avoidable",
);
add(
  "t-meta",
  "Branch, version and timestamps are missing",
  "Listed as unavailable",
  `${frac(withT, (n) => {
    const b = book(n);
    return b.branches.size === 1 && b.versions.size === 1 && b.withTimestamp === b.messages;
  })} transcripts have all three on every message`,
  "avoidable",
);
add(
  "t-notify",
  "No field separates a background notification from a typed prompt",
  "Listed as a trap",
  `${frac(inter("background"), (n) => lines(path(n)).some((l) => l.origin?.kind === "task-notification"))} marked origin "task-notification" in the transcript`,
  "avoidable",
);
add(
  "t-fork",
  "A fork has no parent reference",
  "Observed",
  `${[1, 2, 3].filter((i) => JSON.stringify(book(`resume-${i}c`).derivedFrom ?? "").includes(hooks(`resume-${i}a`)[0]!.p.session_id)).length}/3 transcripts name the session they were forked from`,
  "avoidable",
);
add(
  "t-think",
  "Thinking is given up",
  "Presented as a cost of leaving transcripts out",
  (() => {
    const all = names.filter((n) => hooks(n).length && existsSync(path(n))).map((n) => book(n));
    return `not in transcripts either: ${all.reduce((a, b) => a + b.thinkingBlocks, 0)} thinking blocks found, ${all.reduce((a, b) => a + b.thinkingWithText, 0)} with text`;
  })(),
  "misleading",
);
const back = json("backfill.json");
add(
  "t-backfill",
  "Sessions run without capture installed",
  "Not considered",
  `${back.recoverable}/${back.sessionsWithoutHooks} recoverable from the transcript`,
  "new",
);

// --- What is wrong with transcripts
const pre = { seen: 0, of: 0 };
const stop = { seen: 0, of: 0 };
const end = { seen: 0, of: 0 };
for (const n of names.filter((x) => !/^(version|unknown|async|resume)/.test(x))) {
  const hs = hooks(n);
  for (const h of hs) {
    const snap = lines(h.file.replace(/json$/, "snap"));
    const blocks = snap.flatMap((l) =>
      Array.isArray(l.message?.content) ? l.message.content : [],
    );
    if (h.p.agent_id || !existsSync(path(n))) continue;
    if (/^PostToolUse/.test(h.p.hook_event_name)) {
      pre.of++;
      if (blocks.some((b) => b.type === "tool_result" && b.tool_use_id === h.p.tool_use_id))
        pre.seen++;
    }
    if (h.p.hook_event_name === "Stop") {
      const tail = (h.p.last_assistant_message ?? "").trim().split("\n").pop()!.slice(0, 40);
      stop.of++;
      if (tail && blocks.some((b) => b.type === "text" && b.text.includes(tail))) stop.seen++;
    }
    if (h.p.hook_event_name === "SessionEnd" && h === hs.at(-1)) {
      end.of++;
      const late = lines(h.p.transcript_path).slice(snap.length);
      if (!late.some((l) => l.type === "user" || l.type === "assistant")) end.seen++;
    }
  }
}
const tail = json("tail-latency.json");
add(
  "t-lag",
  "The transcript lags the session",
  "Stated from the docs, not measured",
  `when a result hook ran, the result was in the file ${pre.seen}/${pre.of} times; the final message was there at Stop ${stop.seen}/${stop.of} times; everything was there at SessionEnd ${end.seen}/${end.of} times. Tailing sees a record after ${tail.medianMs} ms (median), ${tail.maxMs} ms at worst`,
  "confirmed",
);
const texts = [...like("text-SIGKILL"), ...inter("kill-text")];
add(
  "t-kill",
  "SIGKILL while text is streaming",
  "Not tested",
  `the partial text is missing from ${frac(texts, (n) => book(n).texts === 0)} transcripts; in interactive runs MessageDisplay had already delivered part of it in ${frac(inter("kill-text"), (n) => has(n, "MessageDisplay"))}`,
  "new",
);
const off = names.filter((n) => /^nopersist/.test(n));
add(
  "t-off",
  "Transcripts can be switched off",
  "Not considered",
  `${frac(off, (n) => hooks(n).length > 0 && !existsSync(path(n)))} runs with transcripts disabled wrote no file while hooks still fired`,
  "new",
);
const versions = (json("versions.json") as unknown as Json[]).filter((v) => v.ok);
add(
  "t-format",
  "The transcript format is internal, so do not depend on it",
  "Stated from the docs, not measured",
  `docs confirm it can change on any release. One unchanged reader got calls, results, failures, timestamps, branch, exact tokens, subagent text and links right on ${versions.filter((v) => v.calls === 4 && v.callsWithResult === 4 && v.failures === 1 && v.timestamps && v.branch && v.outputTokens === v.reportedOutputTokens && v.subagentLinked === 1 && v.subagentTexts > 0).length}/${versions.length} releases (${versions[0]!.version} to ${versions.at(-1)!.version}). Approval and cost fields exist on ${versions.filter((v) => v.cost && v.decisions === 4).length}/${versions.length}`,
  "misleading",
);
const unk = json("unknown-event.json") as unknown as Json[];
const dead = unk.filter((u) => u.hooksRecorded === 0);
add(
  "h-unknown",
  "Hook events are the stable, documented choice",
  "Assumed",
  `on ${[...new Set(dead.map((d) => d.version))].join(", ")} one unknown event name disabled every hook (${dead.length}/${dead.length} cases, no events recorded); ${[...new Set(unk.map((u) => u.version))].filter((v) => !dead.some((d) => d.version === v)).join(" and ")} ignored it`,
  "new",
);

// --- Can the two sources be joined?
const join3: Record<"calls" | "prompts" | "messages", [number, number]> = {
  calls: [0, 0],
  prompts: [0, 0],
  messages: [0, 0],
};
for (const n of names.filter((x) => !/^(version|unknown|async|text|tool|i-kill|resume)/.test(x))) {
  if (!hooks(n).length || !existsSync(path(n))) continue;
  const file = lines(path(n));
  const ids = new Set(book(n).calls.map((c) => c.id));
  const prompts = new Set(file.map((l) => l.promptId));
  const messages = new Set(file.flatMap((l) => [l.uuid, l.message?.id]));
  for (const { p } of hooks(n)) {
    if (p.transcript_path !== path(n)) continue;
    if (p.hook_event_name === "PreToolUse") {
      join3.calls[1]++;
      if (ids.has(p.tool_use_id)) join3.calls[0]++;
    }
    if (p.hook_event_name === "UserPromptSubmit") {
      join3.prompts[1]++;
      if (prompts.has(p.prompt_id)) join3.prompts[0]++;
    }
    if (p.hook_event_name === "MessageDisplay") {
      join3.messages[1]++;
      if (messages.has(p.message_id)) join3.messages[0]++;
    }
  }
}
add(
  "join",
  "Hooks and transcripts can be joined",
  "Not considered",
  `shared IDs match for ${join3.calls.join("/")} tool calls (tool_use_id), ${join3.prompts.join("/")} prompts (prompt_id) and ${join3.messages.join("/")} message chunks (message_id)`,
  "new",
);
// Message IDs differ, so try the full text instead (whitespace-insensitive).
const flat = (t: string) => t.replace(/\s+/g, "");
const text = [0, 0];
for (const n of names.filter((x) => !/^(version|unknown|async|text|tool|i-kill|resume)/.test(x))) {
  if (!hooks(n).length || !existsSync(path(n))) continue;
  const shown = new Map<string, string>();
  const own = hooks(n).filter((h) => h.p.transcript_path === path(n));
  for (const { p } of own)
    if (p.hook_event_name === "MessageDisplay")
      shown.set(p.message_id, (shown.get(p.message_id) ?? "") + p.delta);
  const stored = new Map<string, string>();
  for (const l of lines(path(n)))
    if (l.type === "assistant" && !l.isAbortedMidStream && Array.isArray(l.message.content))
      for (const b of l.message.content)
        if (b.type === "text") stored.set(l.message.id, (stored.get(l.message.id) ?? "") + b.text);
  const all = new Set([...stored.values()].map(flat));
  if (own.some((h) => h.p.hook_event_name === "Interrupt")) continue;
  for (const t of shown.values()) {
    text[1]!++;
    if (all.has(flat(t))) text[0]!++;
  }
}
add(
  "join-text",
  "Matching messages by text instead",
  "Not considered",
  `${text.join("/")} complete messages match exactly (interrupted ones left out)`,
  "new",
);
const escs = ["esc-tool", "esc-text", "perm-esc", "perm-no"].flatMap(inter);
add(
  "t-interrupt",
  "Interruption in the transcript",
  "Not considered",
  `marked in ${frac(escs, (n) => book(n).interruptions > 0)} interactive interruptions; hooks marked ${frac(escs, (n) => has(n, "Interrupt"))}`,
  "new",
);
const dir = join(import.meta.dir, "results");
mkdirSync(dir, { recursive: true });
const save = (n: string, v: unknown) =>
  writeFileSync(join(dir, n), `${JSON.stringify(v, null, 2)}\n`);
save("claims.json", claims);
save("versions.json", versions);
save("otel-outage.json", outage);
save("spool.json", spool);
save(
  "sequences.json",
  Object.fromEntries(
    names
      .filter((n) => !/^(version|unknown|smoke|timing|tail|otel-outage)/.test(n))
      .sort()
      .map((n) => [
        n,
        hooks(n).map(
          (h) =>
            `${h.p.agent_id ? "sub:" : ""}${h.p.hook_event_name}${h.p.reason || h.p.source ? `:${h.p.reason ?? h.p.source}` : ""}`,
        ),
      ]),
  ),
);
const runs = readdirSync(OUT).filter((n) => existsSync(join(OUT, n, "settings.json")));
const failedSignIn = (json("versions.json") as unknown as Json[]).filter((v) => !v.ok).length;
save("summary.json", {
  runs: runs.length,
  couldNotSignIn: failedSignIn,
  hookPayloads: names.reduce((a, n) => a + hooks(n).length, 0),
  largestPayloadBytes: biggest,
});
for (const c of claims)
  console.log(`${c.verdict.toUpperCase().padEnd(11)} ${c.topic}\n            ${c.measured}`);
