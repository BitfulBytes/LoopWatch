import { recordSession } from "../record-session.ts";
import { recipes } from "../repositories.ts";

/** In the middle of a turn, nothing is recorded for 14 minutes and nothing explains why. */
const session = recordSession({
  id: "long-pause",
  repository: recipes,
  startedAt: "2026-12-04T15:40:00.000Z",
});

session.start();
session.wait(1);
session.prompt("Show the preparation time on each recipe card.");
session.wait(4);
const read = session.call("Read", { file_path: "/work/recipe-box/src/RecipeCard.tsx" });
session.wait(0.3);
session.complete(
  read,
  "1\texport function RecipeCard({ recipe }: Props) {\n2\t  return <h2>{recipe.title}</h2>;\n3\t}",
);

session.wait(14 * 60);
session.say("The card only shows the title, so I'll add the time next to it.");
session.edit(
  "src/RecipeCard.tsx",
  2,
  "  return <h2>{recipe.title}</h2>;",
  "  return <h2>{recipe.title} ({recipe.minutes} min)</h2>;",
);
session.wait(4);
session.say("Each card now shows the preparation time after the title.");

export const longPause = session.events;
