import { recordSession } from "../record-session.ts";
import { recipes } from "../repositories.ts";

/**
 * Started from the same messages as `relayed-request`, for another part of the work. Only the other agent's
 * note tells the two apart.
 */
const session = recordSession({
  id: "shared-request",
  repository: recipes,
  startedAt: "2026-12-03T13:00:20.000Z",
});

session.start();
session.relay(
  { from: "user", text: "Let people print a recipe without the photos." },
  { from: "user", text: "Keep the ingredients on the first page." },
  {
    from: "note",
    text: "Add a print button to the recipe card.\nAnother thread is working on the print styles.",
  },
);
session.wait(4);
session.say("I'll put the button next to the title.");
session.edit(
  "src/RecipeCard.tsx",
  2,
  "  return <h2>{recipe.title}</h2>;",
  "  return <h2>{recipe.title} <PrintButton /></h2>;",
);
session.wait(3);
session.say("The recipe card has a print button now.");

export const sharedRequest = session.events;
