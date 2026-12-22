// biome-ignore-all lint/style/noNonNullAssertion: throwaway measurement script
// Interactive scenarios driven through tmux, all at once. Usage: bun interactive.ts <round>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG, cleanEnv, hooks, hooksFor, OUT, recorder, setup, sleep, WORK } from "./lib.ts";

await setup();
const round = process.argv[2] ?? "1";
const pick = process.argv.slice(3);
type T = {
  send: (s: string) => Promise<void>;
  key: (k: string) => Promise<void>;
  wait: (event: string, n?: number, ms?: number) => Promise<boolean>;
  count: (event: string) => number;
  kill: () => Promise<void>;
  pid: () => Promise<number>;
};
const S: Record<string, (t: T) => Promise<void>> = {
  "esc-tool": async (t) => {
    await t.send("Run the Bash command 'sleep 20' in the foreground, then reply done.");
    await t.wait("PreToolUse");
    await sleep(2500);
    await t.key("Escape");
    await t.wait("Interrupt");
  },
  "esc-text": async (t) => {
    await t.send("Write a 1500 word story about a fish. Start immediately.");
    await t.wait("MessageDisplay", 1, 60000);
    await sleep(1500);
    await t.key("Escape");
    await t.wait("Interrupt");
  },
  "perm-esc": async (t) => {
    await t.send("Run the Bash command: curl -s http://127.0.0.1:1/");
    await t.wait("PermissionRequest");
    await sleep(1500);
    await t.key("Escape");
    await t.wait("Interrupt");
  },
  "perm-no": async (t) => {
    await t.send("Run the Bash command: curl -s http://127.0.0.1:1/");
    await t.wait("PermissionRequest");
    await sleep(1500);
    await t.key("4");
    await t.wait("Interrupt", 1, 8000);
  },
  "perm-yes": async (t) => {
    await t.send("Run the Bash command: curl -s http://127.0.0.1:1/  then reply done.");
    await t.wait("PermissionRequest");
    await sleep(1500);
    await t.key("1");
    await t.wait("Stop");
  },
  "compact-clear": async (t) => {
    await t.send("Reply with the word ok.");
    await t.wait("Stop");
    await sleep(1000);
    await t.send("/compact");
    await t.wait("PostCompact", 1, 30000);
    await sleep(1500);
    await t.send("/clear");
    await t.wait("SessionStart", 3, 8000);
    await sleep(1000);
    await t.send("Reply with the word yes.");
    await t.wait("Stop", 2);
  },
  "mid-turn": async (t) => {
    await t.send("Run the Bash command 'sleep 8' in the foreground, then reply done.");
    await t.wait("PreToolUse");
    await sleep(2000);
    await t.send("also say banana");
    await t.wait("Stop");
  },
  background: async (t) => {
    await t.send(
      "Run the Bash command 'sleep 6' with run_in_background true, then reply started immediately.",
    );
    await t.wait("Stop", 2, 25000);
  },
  question: async (t) => {
    await t.send(
      "Use the AskUserQuestion tool to ask me whether I prefer red or blue, then reply with my choice.",
    );
    await t.wait("PreToolUse");
    await sleep(3000);
    await t.key("Enter");
    await t.wait("Stop", 1, 15000);
  },
  "subagent-text": async (t) => {
    await t.send(
      "Use the Agent tool to launch a general-purpose subagent told to: first write one sentence about its plan, then run the Bash command 'sleep 2', then report. Then reply done.",
    );
    await t.wait("SubagentStop", 1, 35000);
    await sleep(3000);
  },
  "terminal-closed": async (t) => {
    await t.send("Run the Bash command 'sleep 20' in the foreground, then reply done.");
    await t.wait("PreToolUse");
    await sleep(2500);
    await t.kill();
  },
  "kill-text": async (t) => {
    await t.send("Write a 1500 word story about a fish. Start immediately.");
    await t.wait("MessageDisplay", 1, 60000);
    await sleep(1500);
    process.kill(await t.pid(), "SIGKILL");
  },
};

const stateFile = join(CONFIG, ".claude.json");
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {};
Object.assign(state, { hasCompletedOnboarding: true, theme: "dark" });
state.projects ??= {};
const names = Object.keys(S).filter((n) => !pick.length || pick.includes(n));
const cwdOf = (n: string) => join(WORK, `repo-i-${n}-${round}`);
for (const n of names) {
  mkdirSync(cwdOf(n), { recursive: true });
  await Bun.$`git init -q -b main`.cwd(cwdOf(n));
  state.projects[cwdOf(n)] = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true };
}
writeFileSync(stateFile, JSON.stringify(state, null, 2));

const socket = `lwspike${round}`;
const tmux = (...a: string[]) => Bun.$`tmux -L ${socket} ${a}`.quiet().nothrow();
async function run(n: string) {
  const id = `i-${n}-${round}`;
  const dir = join(OUT, id, "hooks");
  mkdirSync(dir, { recursive: true });
  const settings = join(OUT, id, "settings.json");
  writeFileSync(settings, JSON.stringify(hooksFor(recorder(dir)), null, 2));
  const env = Object.entries(cleanEnv()).map(([k, v]) => `${k}=${v}`);
  const allow =
    n === "terminal-closed" || n.startsWith("perm") ? "Bash(sleep:*)" : "Bash(sleep:*) Agent";
  await tmux(
    ...["new-session", "-d", "-s", n, "-x", "160", "-y", "45", "-c", cwdOf(n)],
    ...["env", "-i", ...env, "claude", "--model", "haiku", "--permission-mode", "default"],
    ...["--settings", settings, "--allowedTools", allow],
  );
  const count = (e: string) => hooks(id).filter((h) => h.p.hook_event_name === e).length;
  const wait = async (e: string, k = 1, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (count(e) >= k) return true;
      await sleep(100);
    }
    console.log(`${id}: no ${e} x${k} within ${ms} ms`);
    return false;
  };
  const t: T = {
    count,
    wait,
    send: async (s) => {
      await tmux("send-keys", "-t", n, "-l", s);
      await sleep(700);
      await tmux("send-keys", "-t", n, "Enter");
    },
    key: async (k) => void (await tmux("send-keys", "-t", n, k)),
    kill: async () => void (await tmux("kill-session", "-t", n)),
    pid: async () => Number((await tmux("list-panes", "-t", n, "-F", "#{pane_pid}")).stdout),
  };
  await wait("SessionStart");
  await sleep(2500);
  await S[n]!(t);
  await sleep(2500);
  writeFileSync(join(OUT, id, "screen.txt"), (await tmux("capture-pane", "-p", "-t", n)).stdout);
  if (!["terminal-closed", "kill-text"].includes(n)) {
    await t.send("/exit");
    await wait("SessionEnd", n === "compact-clear" ? 2 : 1, 6000);
    await t.kill();
  }
  await sleep(1500);
  console.log("ran", id);
}
await Promise.all(names.map(run));
