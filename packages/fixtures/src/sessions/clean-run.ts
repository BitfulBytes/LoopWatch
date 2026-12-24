import { recordSession } from "../record-session.ts";
import { bookshop } from "../repositories.ts";

/**
 * Nothing goes wrong, but nothing says the task succeeded either, so the outcome is still unknown.
 *
 * It has two long quiet periods that are not inactivity: a call waiting for approval, and the time
 * between the end of a turn and the next prompt.
 */
const session = recordSession({
  id: "clean-run",
  repository: bookshop,
  startedAt: "2026-12-01T09:00:00.000Z",
});

session.start();
session.wait(1);
session.prompt("Let customers filter the book list by language.");
session.wait(4);
session.say("I'll look at how the list is filtered today.");
const read = session.call("Read", { file_path: "/work/bookshop-api/src/books.ts" });
session.wait(0.3);
session.complete(
  read,
  "1\texport function listBooks(books: Book[], filter: Filter) {\n2\t  return books.filter((book) => matchesAuthor(book, filter));\n3\t}",
);
session.wait(6);
session.edit(
  "src/books.ts",
  2,
  "  return books.filter((book) => matchesAuthor(book, filter));",
  "  return books.filter((book) => matchesAuthor(book, filter) && matchesLanguage(book, filter));",
);
session.wait(5);
const test = session.run("bun test");
session.wait(3);
session.complete(test, "14 pass\n0 fail\nRan 14 tests across 3 files. [2.61s]");
session.wait(4);
session.say("The book list now accepts a language filter.");

session.wait(35 * 60);
session.prompt("Install the ISO language list package and use it for validation.");
session.wait(5);
const install = session.run("bun add example-language-codes");
session.wait(8 * 60);
session.approve(install);
session.wait(2);
session.complete(install, "installed example-language-codes@1.0.0\n\n1 package installed [1.42s]");
session.wait(6);
session.edit("src/filter.ts", 8, "  language: string;", "  language: LanguageCode;");
session.wait(4);
session.say("The filter now uses the package's list of language codes.");

export const cleanRun = session.events;
