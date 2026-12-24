import { recordSession } from "../record-session.ts";
import { bookshop } from "../repositories.ts";

/**
 * Texts that would fill the screen: a command of 390 lines, a command and an error that are one very
 * long line, a long output, and a long prompt, relayed message and reply.
 */
const session = recordSession({
  id: "long-text",
  repository: bookshop,
  startedAt: "2026-12-04T10:00:00.000Z",
});

const numbered = (count: number, line: (number: number) => string) =>
  Array.from({ length: count }, (_, index) => line(index + 1));

session.start();
session.prompt(
  [
    "Add a list of example books, so the shop is not empty when someone tries it.",
    "",
    "Please make sure that:",
    ...numbered(18, (number) => `${number}. shelf ${number} has at least one book`),
  ].join("\n"),
  ["image"],
);
session.wait(4);
session.say("I'll write the examples to a file first.");
const write = session.run(
  [
    "cat > src/examples.csv <<'END'",
    "id,title,shelf",
    ...numbered(387, (number) => `${number},Example book ${number},${(number % 18) + 1}`),
    "END",
  ].join("\n"),
);
session.wait(0.4);
session.complete(write, "");
session.wait(3);
const ids = numbered(1500, (number) => `book-${number}`);
const load = session.run(`bun run load-examples --only ${ids.join(",")}`);
session.wait(2);
session.fail(load, `Exit code 1\nerror: Unknown books: ${ids.join(", ")}`);
session.wait(5);
const test = session.run("bun test src/examples.test.ts");
session.wait(3);
session.fail(
  test,
  [
    "Exit code 1",
    "src/examples.test.ts:",
    ...numbered(60, (number) => `(pass) finds example book ${number}`),
    "(fail) has a book on every shelf",
    "60 pass",
    "1 fail",
  ].join("\n"),
);
session.wait(4);
session.relay({
  from: "agent",
  text: [
    "The shelves have new names. Use these in the examples:",
    ...numbered(18, (number) => `- shelf ${number} is now called "Example shelf ${number}"`),
  ].join("\n"),
});
session.wait(5);
session.say(
  [
    "Not every shelf has a book yet. These are the shelves I still have to fill:",
    ...numbered(14, (number) => `- Example shelf ${number}`),
    "I'll continue with those.",
  ].join("\n"),
);

export const longText = session.events;
