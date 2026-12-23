import { env, github } from "./github.ts";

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

const deadline = Date.now() + WAIT_MS;
let result = await ciResult();
while (!result && Date.now() < deadline) {
  await Bun.sleep(15_000);
  result = await ciResult();
}
if (result !== "success") throw new Error(`Not merging: CI is ${result ?? "still running"}.`);

// GitHub refuses if a newer commit was pushed, the branch is behind main, or it conflicts. It also
// refuses changes to workflow files, because the workflow's token may not make them.
await github(`/pulls/${number}/merge`, "PUT", { sha, merge_method: "squash" });
console.log(`Merged ${sha}.`);
