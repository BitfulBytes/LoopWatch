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

[`review-pr`](../../.claude/skills/review-pr/SKILL.md) lists what counts as one-way. Changes to how the gate
classifies pull requests count too, but documentation about it, such as this file, does not.

The review has to return a verdict that matches [`verdict.schema.json`](verdict.schema.json). Claude Code
checks it and makes the reviewer try again on a mismatch. If there is still no valid verdict, the review
job fails and the pull request counts as one-way.

The workflow, the rules and the reviewer's instructions are read from `main`, so a pull request cannot
loosen its own review.

## When it merges

The gate only labels and comments until the repository variable `PR_GATE_MERGE` is `on`. It does not touch
drafts. With the variable on, every ready pull request gets one of these:

- **The review found problems:** nothing merges and nobody is asked. A new push starts a new review.
- **Two-way door:** squash-merges once CI passes.
- **One-way door:** GitHub asks the reviewer of the `one-way-door` environment. Approving squash-merges that
  commit once CI passes. A new push needs a new approval.

A pull request that was already open when the variable was turned on is left alone until its next push.

If the merge fails, for example because of a conflict, the gate says why in a comment.

To overrule the gate, merge by hand. To stop it, delete the variable.

## Limits

- A pull request can merge while it is behind `main`, as long as it does not conflict. CI then runs on
  `main`, but nothing undoes the merge if it fails.
- Approved changes to workflow files have to be merged by hand, because GitHub does not let a workflow
  do it.
- The gate guards against mistakes. It does not stop someone who can change the repository's settings.
