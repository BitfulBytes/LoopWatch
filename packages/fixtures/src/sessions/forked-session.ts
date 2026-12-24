import { recordSession } from "../record-session.ts";
import { bookshop } from "../repositories.ts";
import { cleanRun } from "./clean-run.ts";

/** A fork of `clean-run`. It repeats all of its parent's work, then tries something else. */
const session = recordSession({
  id: "forked-session",
  repository: bookshop,
  startedAt: "2026-12-10T09:30:00.000Z",
});

session.forkFrom(cleanRun, "Now let customers filter by price as well.");
session.wait(4);
session.say("I'll add a price range next to the language filter.");
session.edit(
  "src/books.ts",
  18,
  "  return books;",
  "  return books.filter((book) => book.price <= maxPrice);",
);
session.wait(3);
const test = session.run("bun test");
session.wait(3);
session.complete(test, "13 pass\n0 fail\nRan 13 tests across 3 files. [2.41s]");
session.wait(3);
session.say("Customers can now filter by price as well.");

export const forkedSession = session.events;
