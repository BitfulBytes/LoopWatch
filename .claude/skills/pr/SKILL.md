---

name: pr
description: Use when writing or updating a pull request description in this repository.
---

Use this template. Keep any attribution lines you were told to add around it.

```markdown
<One or two sentences: what changes and why.>

Ticket: <LW-number with link, or "none">

## Summary

<diagram, diff sketch or tree>

## Scope

<What the ticket asks for, in your own words, one bullet per requirement. Mark anything left out.>

## Evidence

- **Before:** <output, failing test or screenshot>
  **After:** <output, passing test or screenshot>

Not tested: <what you could not check, or "nothing">

## Merge danger

**Door:** <one-way or two-way>

<Why, in one sentence.>

**Blast radius:** <who or what is affected if this is wrong>

## Decisions for you

<Only if there are any. Each with your recommendation.>
```

## Summary

Pick the smallest view that makes the key point clear, and skip it when a sentence is enough:

- pseudocode for logic
- a call tree for control flow
- a component tree for UI
- a file tree for a refactor
- a Mermaid diagram for interaction between parts
- a `diff` block when the point is what changed in one of these

## Scope

The automatic reviewer cannot open Linear, so it checks the code against this section. The repository
is public: describe the requirements, and leave out anything private from the ticket.

## Evidence

Show that the change works. A screenshot is best for a visual change. Otherwise show the test or command
that failed before and passes now. Never include captured session content or personal paths.

## Merge danger

A two-way door can be undone by reverting the pull request. A one-way door cannot, or only at a high
cost. `docs/pr-gate.md` lists what counts as one-way here. If the pull request has anything under
"Decisions for you", it is one-way. When unsure, write one-way.

Your rating can only make the gate stricter. A separate reviewer makes its own.
