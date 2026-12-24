import { recordSession } from "../record-session.ts";
import { recipes } from "../repositories.ts";

/** The agent repeats one search five times and gets the same empty result. No call fails. */
const session = recordSession({
  id: "repeated-tool-call",
  repository: recipes,
  startedAt: "2026-12-03T10:05:00.000Z",
});

session.start();
session.wait(1);
session.prompt("Where do we convert cups to grams?");
session.wait(3);
session.say("I'll search for the conversion.");
for (let attempt = 0; attempt < 5; attempt++) {
  const search = session.call("Grep", { pattern: "cupsToGrams", path: "/work/recipe-box/src" });
  session.wait(0.4);
  session.complete(search, "No matches found");
  session.wait(4);
}
session.say("I could not find a function that converts cups to grams.");

export const repeatedToolCall = session.events;
