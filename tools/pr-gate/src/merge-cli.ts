import { env, github, type PullRequest } from "./github.ts";

const CI_CHECK = "check"; // the job in .github/workflows/ci.yml
const WAIT_MS = 20 * 60_000;

const number = env("PR_NUMBER");
const sha = env("HEAD_SHA");

async function ciResult(): Promise<string | null> {
  const { check_runs: runs } = await github<{
    check_runs: { conclusion: string | null; app: { slug: string } }[];
  }>(`/commits/${sha}/check-runs?check_name=${CI_CHECK}`);
  return runs.find((run) => run.app.slug === "github-actions")?.conclusion ?? null;
}

async function waitForCi(): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    // GitHub does not run CI on a pull request that conflicts, so waiting would be pointless.
    const { mergeable } = await github<PullRequest>(`/pulls/${number}`);
    if (mergeable === false) throw new Error("It conflicts with `main`.");
    const result = await ciResult();
    if (result === "success") return;
    if (result) throw new Error(`CI ended with ${result}.`);
    await Bun.sleep(15_000);
  }
  throw new Error("CI did not finish in time.");
}

async function merge(): Promise<void> {
  await waitForCi();
  // GitHub refuses if a newer commit was pushed. It also refuses changes to workflow files, because the
  // workflow's token may not make them.
  await github(`/pulls/${number}/merge`, "PUT", { sha, merge_method: "squash" });
}

const pull = await github<PullRequest>(`/pulls/${number}`);
if (pull.state === "closed" || pull.head.sha !== sha) {
  console.log("Nothing to merge: the pull request was closed or has a newer commit.");
  process.exit();
}

try {
  await merge();
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  await github(`/issues/${number}/comments`, "POST", {
    body: `**Not merged** (${sha.slice(0, 7)}). ${reason}\n\nA new push starts a new review.`,
  });
  throw error;
}
console.log(`Merged ${sha}.`);

// A merge made with the workflow's token does not start CI on main by itself.
await github("/actions/workflows/ci.yml/dispatches", "POST", { ref: "main" });
