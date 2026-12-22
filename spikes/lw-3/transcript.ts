// biome-ignore-all lint/style/noNonNullAssertion: throwaway measurement script
// A small, tolerant transcript reader. It answers one question: what can be rebuilt from the
// transcript files alone? It never throws on unknown records.
// Usage: bun transcript.ts <session.jsonl>   (prints counts only, never content)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Json, lines } from "./lib.ts";

export type Call = {
  id: string;
  name: string;
  at?: string;
  agent?: string;
  resultAt?: string;
  isError?: boolean;
  decision?: string;
  decidedBy?: string;
};

export function rebuild(file: string) {
  const sub = file.replace(/\.jsonl$/, "/subagents");
  const agents = existsSync(sub)
    ? readdirSync(sub)
        .filter((f) => f.endsWith(".jsonl"))
        .map((f) => {
          const meta = join(sub, f.replace(/\.jsonl$/, ".meta.json"));
          const m: Json = existsSync(meta) ? JSON.parse(readFileSync(meta, "utf8")) : {};
          return {
            id: f.replace(/^agent-|\.jsonl$/g, ""),
            rows: lines(join(sub, f)),
            launchedBy: m.toolUseId as string | undefined,
            parentAgent: m.parentAgentId as string | undefined,
          };
        })
    : [];
  const main = lines(file);
  // Older versions have no toolUseId in the metadata, but the Agent result names the agent.
  for (const l of [main, ...agents.map((a) => a.rows)].flat()) {
    const a = agents.find((x) => x.id === l.toolUseResult?.agentId);
    if (a) a.launchedBy ??= l.message?.content?.[0]?.tool_use_id;
  }
  const calls = new Map<string, Call>();
  const usage = new Map<string, Json>();
  const out = {
    records: main.length,
    recordTypes: {} as Record<string, number>,
    typedPrompts: 0,
    systemPrompts: 0,
    texts: 0,
    subagentTexts: 0,
    thinkingBlocks: 0,
    thinkingWithText: 0,
    interruptions: 0,
    branches: new Set<string>(),
    versions: new Set<string>(),
    withTimestamp: 0,
    messages: 0,
    agents: agents.map(({ id, launchedBy, parentAgent }) => ({ id, launchedBy, parentAgent })),
    costUSD: undefined as number | undefined,
    derivedFrom: undefined as unknown,
  };
  for (const { rows, agent } of [
    { rows: main, agent: undefined as string | undefined },
    ...agents.map((a) => ({ rows: a.rows, agent: a.id as string | undefined })),
  ])
    for (const l of rows) {
      if (!agent) out.recordTypes[l.type] = (out.recordTypes[l.type] ?? 0) + 1;
      if (l.type === "cost-state") out.costUSD = l.totalCostUSD;
      if (l.type === "derived-from") out.derivedFrom = l;
      if (l.type !== "user" && l.type !== "assistant") continue;
      out.messages++;
      if (l.timestamp) out.withTimestamp++;
      if (l.gitBranch) out.branches.add(l.gitBranch);
      if (l.version) out.versions.add(l.version);
      const content = l.message?.content;
      if (l.type === "assistant" && l.message?.usage && l.message.model !== "<synthetic>")
        usage.set(l.message.id, l.message.usage); // one entry per message: rows repeat the usage
      const blocks: Json[] =
        typeof content === "string" ? [{ type: "text", text: content }] : (content ?? []);
      for (const b of blocks) {
        if (b.type === "tool_use")
          calls.set(b.id, { id: b.id, name: b.name, at: l.timestamp, agent });
        else if (b.type === "tool_result") {
          const c = calls.get(b.tool_use_id);
          if (!c) continue;
          c.resultAt = l.timestamp;
          c.isError = Boolean(b.is_error);
          c.decision = l.permissionDecision?.decision ?? (l.toolDenialKind ? "reject" : undefined);
          c.decidedBy = l.permissionDecision?.source ?? (l.toolDenialByPerson ? "user" : undefined);
        } else if (b.type === "thinking") {
          out.thinkingBlocks++;
          if (b.thinking) out.thinkingWithText++;
        } else if (b.type === "text" && l.type === "assistant") {
          if (agent) out.subagentTexts++;
          else out.texts++;
        } else if (b.type === "text" && l.type === "user" && !agent && !l.isMeta) {
          if (/^\[Request interrupted/.test(b.text)) out.interruptions++;
          else if (
            l.promptSource === "system" ||
            /^<(task-notification|command|local-command)/.test(b.text)
          )
            out.systemPrompts++;
          else out.typedPrompts++;
        }
      }
    }
  const sum = (k: string) => [...usage.values()].reduce((a, u) => a + (u[k] ?? 0), 0);
  return {
    ...out,
    calls: [...calls.values()],
    tokens: {
      input: sum("input_tokens"),
      output: sum("output_tokens"),
      cacheRead: sum("cache_read_input_tokens"),
      cacheWrite: sum("cache_creation_input_tokens"),
    },
  };
}

if (import.meta.main) {
  const r = rebuild(process.argv[2]!);
  const by = (k: keyof Call) =>
    r.calls.reduce<Record<string, number>>((a, c) => {
      const v = String(c[k]);
      a[v] = (a[v] ?? 0) + 1;
      return a;
    }, {});
  console.log({
    ...r,
    branches: r.branches.size,
    versions: [...r.versions],
    derivedFrom: Boolean(r.derivedFrom),
    agents: { total: r.agents.length, linked: r.agents.filter((a) => a.launchedBy).length },
    calls: {
      total: r.calls.length,
      withResult: r.calls.filter((c) => c.resultAt).length,
      byTool: by("name"),
      byDecider: by("decidedBy"),
    },
  });
}
