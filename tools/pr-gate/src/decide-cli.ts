import { appendFile } from "node:fs/promises";
import { COMMENT_MARKER, renderComment } from "./comment.ts";
import { decide } from "./decision.ts";
import { env, GitHubError, github, githubList, type PullRequest } from "./github.ts";
import { parseVerdict } from "./verdict.ts";

const LABELS = {
  "one-way": { name: "one-way-door", color: "d93f0b", description: "Hard to undo, needs approval" },
  "two-way": { name: "two-way-door", color: "0e8a16", description: "Easy to undo" },
};

const number = env("PR_NUMBER");
const sha = env("HEAD_SHA");
const merging = process.env.MERGING === "on";

async function readPullRequest(): Promise<PullRequest> {
  const pull = await github<PullRequest>(`/pulls/${number}`);
  // The file list below is always for the latest commit, so it must be the reviewed one.
  if (pull.head.sha !== sha) throw new Error("A newer commit was pushed. Its own run decides.");
  return pull;
}

async function requireApprovalStep(): Promise<void> {
  // GitHub creates a missing environment on first use, with nobody to approve it.
  const { protection_rules: rules } = await github<{ protection_rules: { type: string }[] }>(
    "/environments/one-way-door",
  );
  if (!rules.some((rule) => rule.type === "required_reviewers")) {
    throw new Error(
      "The one-way-door environment has no required reviewer. See tools/pr-gate/README.md.",
    );
  }
}

async function setLabel(door: "one-way" | "two-way"): Promise<void> {
  const label = LABELS[door];
  const other = LABELS[door === "one-way" ? "two-way" : "one-way"];
  await github("/labels", "POST", label).catch(ignore(422)); // already exists
  await github(`/issues/${number}/labels`, "POST", { labels: [label.name] });
  await github(`/issues/${number}/labels/${other.name}`, "DELETE").catch(ignore(404));
}

function ignore(status: number) {
  return (error: unknown) => {
    if (!(error instanceof GitHubError && error.status === status)) throw error;
  };
}

async function setComment(body: string): Promise<void> {
  const comments = await githubList<{ id: number; body: string; user: { login: string } }>(
    `/issues/${number}/comments`,
  );
  const existing = comments.find(
    (comment) =>
      comment.user.login === "github-actions[bot]" && comment.body.startsWith(COMMENT_MARKER),
  );
  if (existing) await github(`/issues/comments/${existing.id}`, "PATCH", { body });
  else await github(`/issues/${number}/comments`, "POST", { body });
}

if (merging) await requireApprovalStep();
const pull = await readPullRequest();
const files = await githubList<{ filename: string; previous_filename?: string }>(
  `/pulls/${number}/files`,
);
await readPullRequest();

const decision = decide({
  paths:
    files.length === pull.changed_files
      ? files.flatMap(({ filename, previous_filename: old }) =>
          old ? [filename, old] : [filename],
        )
      : null,
  body: pull.body ?? "",
  verdict: parseVerdict(process.env.VERDICT),
});
const comment = renderComment(decision, sha, merging);

if (process.env.DRY_RUN) {
  console.log(comment);
} else {
  await setLabel(decision.door);
  await setComment(comment);
  await appendFile(env("GITHUB_OUTPUT"), `door=${decision.door}\nready=${decision.ready}\n`);
}
