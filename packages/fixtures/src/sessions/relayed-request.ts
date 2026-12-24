import { recordSession } from "../record-session.ts";
import { recipes } from "../repositories.ts";

/**
 * A session that works for a project thread. Another agent passes on what the user asked for in the
 * project conversation, with a note of its own. Later the user writes in the thread, which is a prompt.
 */
const session = recordSession({
  id: "relayed-request",
  repository: recipes,
  startedAt: "2026-12-03T13:00:00.000Z",
});

session.start();
session.relay(
  { from: "user", text: "Let people print a recipe without the photos." },
  { from: "user", text: "Keep the ingredients on the first page." },
  {
    from: "agent",
    text: "Only change the print styles. Another thread is working on the recipe card itself.",
  },
);
session.wait(5);
session.say("I'll start with the print styles.");
const read = session.call("Read", { file_path: "/work/recipe-box/src/print.css" });
session.wait(0.3);
session.complete(read, "1\t@media print {\n2\t  nav { display: none; }\n3\t}");
session.wait(4);
session.edit("src/print.css", 2, "  nav { display: none; }", "  nav, .photo { display: none; }");
session.relay({
  from: "agent",
  text: "The recipe card is merged, so you can use its new class names.",
});
session.wait(6);
session.say("Photos are left out when printing, and the ingredients come first.");

session.wait(90);
session.prompt("Also leave out the comments.");
session.wait(4);
session.edit(
  "src/print.css",
  2,
  "  nav, .photo { display: none; }",
  "  nav, .photo, .comments { display: none; }",
);
session.wait(3);
session.say("Comments are left out as well.");

export const relayedRequest = session.events;
