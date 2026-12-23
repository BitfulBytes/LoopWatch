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

For now the gate only adds a label and a comment. It merges once the repository variable `PR_GATE_MERGE` is
`on`:

- A two-way door with no problems merges once CI passes. With problems, it waits for a new push.
- A one-way door waits for approval on GitHub or in the mobile app. Approving it merges that commit, even
  if the comment lists problems. A new push asks again.

## Limits

- A pull request behind `main` is not merged. Update its branch, which reviews it again.
- Approved changes to workflow files have to be merged by hand, because GitHub does not let a workflow
  do it.
- Merges made by the gate do not start CI on `main`. The up-to-date rule means the same code was
  already checked.
- The gate guards against mistakes. It does not stop someone who can change the repository's settings.
