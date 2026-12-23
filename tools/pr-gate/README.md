# PR gate

Repository tooling, not part of LoopWatch. [`pr-gate.yml`](../../.github/workflows/pr-gate.yml) runs it in
GitHub Actions. Nobody needs to run it by hand.

Every pull request to `main` gets a label:

- **`two-way-door`**: reverting it puts everything back. It can merge without a person.
- **`one-way-door`**: hard or impossible to undo. It waits for approval.

## How the label is chosen

A fresh Claude reviews the diff ([`review-pr`](../../.claude/skills/review-pr/SKILL.md)). It looks for bugs,
checks the change against the description and rates the door. A script then decides. A pull request is
two-way only if all of these hold:

- No changed file matches the fixed rules in [`rules.ts`](src/rules.ts).
- The author did not mark it as one-way.
- The review finished and rated it two-way.

So Claude can make the result stricter but cannot overrule the file rules. Pull requests from forks are
not reviewed and always count as one-way.

The review has to return a verdict that matches [`verdict.schema.json`](verdict.schema.json). Claude Code
checks it and makes the reviewer try again on a mismatch. If there is still no valid verdict, the review
job fails and the pull request counts as one-way.

The workflow, the rules and the reviewer's instructions are read from `main`, so a pull request cannot
loosen its own review.

## What counts as one-way

- It changes a stored data format, the event schema or a migration.
- It deletes data, or writes to or deletes Claude Code's own files.
- It affects privacy or secrets, or lets the server listen beyond this machine.
- It adds or changes a dependency, CI, agent instructions or this gate.
- It records a project decision, or the pull request asks for one.

`rules.ts` catches the ones that show in a file's path. The reviewer and the author judge the rest.

## Trial mode

This is the default. The gate adds a label and a comment, and nothing merges.

It needs two things in the repository settings:

1. **Actions > Policies**: GitHub blocks `pull_request_target` workflows in public repositories by default.
   Create an active policy that targets only `.github/workflows/pr-gate.yml`, tick **Restrict events** and
   choose `pull_request_target`. A policy that covers every workflow would block CI.
2. **Secrets and variables > Actions**: run `claude setup-token` on your machine and save the token as a
   repository secret named `CLAUDE_CODE_OAUTH_TOKEN`. Reviews count against that Claude subscription.

Without the policy, the workflow fails to start and nothing is labelled. Without the secret, every pull
request is labelled one-way.

## Turning on merging

Do these in order. The first step matters most: GitHub creates a missing environment by itself, with
nobody to approve it. The gate checks for this and stops.

1. **Settings > Environments**: create `one-way-door`. Turn on **Required reviewers**, add yourself and
   leave **Prevent self-review** off. Turn off **Allow administrators to bypass**.
2. **Settings > Secrets and variables > Actions > Variables**: add `PR_GATE_MERGE` with the value `on`.
3. Push to any open pull request, so that GitHub has seen a check named `gate`.
4. **Settings > Branches > main**: under required status checks, add `check` and `gate`. Keep **Require
   branches to be up to date**. Turn on **Do not allow bypassing the above settings**.

Then:

- A two-way door with no problems merges once CI passes. With problems, it waits for a new push.
- A one-way door sends you a deployment review request, on GitHub and in the mobile app. Approving it
  merges that commit, even if the comment lists problems. A new push asks again.

To stop, first remove `gate` from the required checks, then delete `PR_GATE_MERGE`. GitHub treats the
skipped check as passed, so leaving it required protects nothing.

## Limits

- A pull request behind `main` is not merged. Update its branch, which reviews it again.
- Approved changes to workflow files have to be merged by hand, because GitHub does not let a workflow
  do it.
- Merges made by the gate do not start CI on `main`. The up-to-date rule means the same code was
  already checked.
- The gate guards against mistakes. It does not stop someone who can change the repository's settings.
