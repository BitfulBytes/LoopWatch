import { recordSession } from "../record-session.ts";
import { recipes } from "../repositories.ts";

/**
 * Parallel work, which no rule should flag. The main agent reads three files at once, and the results
 * arrive in another order. Then two subagents work at the same time, and both repeat a search that the
 * main agent already did.
 */
const session = recordSession({
  id: "parallel-calls",
  repository: recipes,
  startedAt: "2026-12-10T16:25:00.000Z",
});

const search = { pattern: "servings", path: "/work/recipe-box/src" };
const searchResult = "src/recipe.ts:3:  servings: number;\nsrc/scale.ts:1:export function scale(";

session.start();
session.wait(1);
session.prompt(
  "Check whether scaling a recipe also works for halves, in the code and in the tests.",
);
session.wait(4);
const mainSearch = session.call("Grep", search);
session.wait(0.4);
session.complete(mainSearch, searchResult);
session.wait(4);

session.say("I'll read the files involved.");
const recipe = session.call("Read", { file_path: "/work/recipe-box/src/recipe.ts" });
session.wait(0.1);
const scale = session.call("Read", { file_path: "/work/recipe-box/src/scale.ts" });
session.wait(0.1);
const units = session.call("Read", { file_path: "/work/recipe-box/src/units.ts" });
session.wait(0.2);
session.complete(units, '1\texport type Unit = "gram" | "piece";');
session.wait(0.1);
session.complete(
  recipe,
  "1\texport interface Recipe {\n2\t  title: string;\n3\t  servings: number;",
);
session.wait(0.1);
session.complete(scale, "1\texport function scale(recipe: Recipe, servings: number) {");
session.wait(5);

const codeTask = session.call("Agent", {
  description: "Check the scaling code",
  prompt: "Find every place that uses servings and check that it accepts halves.",
});
session.wait(0.2);
const testTask = session.call("Agent", {
  description: "Check the scaling tests",
  prompt: "Find the tests that use servings and check that one covers halves.",
});
const codeAgent = session.subagent("agent-1", codeTask);
const testAgent = session.subagent("agent-2", testTask);
session.wait(3);
const codeSearch = codeAgent.call("Grep", search);
session.wait(0.2);
const testSearch = testAgent.call("Grep", search);
session.wait(0.3);
testAgent.complete(testSearch, searchResult);
session.wait(0.1);
codeAgent.complete(codeSearch, searchResult);
session.wait(4);
testAgent.say("No test covers half a serving.");
session.complete(testTask, "No test covers half a serving.");
session.wait(2);
codeAgent.say("The code accepts any number, including halves.");
session.complete(codeTask, "The code accepts any number, including halves.");
session.wait(4);
session.say("The code accepts halves, but no test covers them.");

export const parallelCalls = session.events;
