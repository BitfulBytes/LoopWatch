import { recordSession } from "../record-session.ts";
import { recipes } from "../repositories.ts";

/**
 * A long session in which Claude Code itself did a lot: it took out old tool output, switched models
 * after a refusal, compacted the conversation, and told the user a few things. The user
 * gave it a name.
 */
const session = recordSession({
  id: "compacted-session",
  repository: recipes,
  startedAt: "2026-12-11T13:05:00.000Z",
});

session.start();
session.wait(1);
session.prompt("Move all recipes from JSON files to the database.");
session.wait(4);
session.say("I'll look at how recipes are loaded today.");
session.rename("Recipes to database");
const read = session.call("Read", { file_path: "/work/recipe-box/src/load-recipes.ts" });
session.wait(0.3);
session.complete(read, "1\texport const recipes = await loadFolder('recipes');");
session.wait(5);
session.compact({
  removed: "tool-output",
  trigger: "auto",
  tokensBefore: 90_400,
  tokensAfter: 38_200,
  durationMs: null,
});
session.wait(3);
session.changeModel({
  from: "example-model",
  to: "example-model-small",
  reason: "refusal",
  refusalCategory: "example",
  onlyThisReply: false,
  message: "Example Model's safeguards flagged this message. Switched to Example Model Small.",
});
session.wait(8);
session.say("Recipes are read once at startup, so I can replace that one call.");
session.edit(
  "src/load-recipes.ts",
  1,
  "export const recipes = await loadFolder('recipes');",
  "export const recipes = await loadTable('recipes');",
);
session.wait(6);
session.notice("warning", "Unknown command: /comapct. Did you mean /compact?");
session.wait(50);
session.compact({
  removed: "conversation",
  trigger: "manual",
  tokensBefore: 158_300,
  tokensAfter: 9100,
  durationMs: 44_000,
});
session.wait(2);
session.prompt("Now check the import with a subagent.");
session.wait(4);
const check = session.call("Agent", { description: "Check the recipe import" });
session.wait(0.3);
session.complete(check, "The subagent is running in the background.");
session.wait(20);
session.stopSubagents();
session.wait(3);
session.notice("notice", "Usage limit reached · continuing automatically at 2:50pm");

export const compactedSession = session.events;
