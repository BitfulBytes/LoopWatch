import { recordSession } from "../record-session.ts";
import { bookshop } from "../repositories.ts";

/** The same build fails four times with the same error, and no file changes in between. */
const session = recordSession({
  id: "repeated-failing-command",
  repository: bookshop,
  startedAt: "2026-12-02T13:20:00.000Z",
});

const buildError =
  'Exit code 1\nsrc/orders.ts:21:24: error: Could not resolve "./currency"\nBuild failed with 1 error';

session.start();
session.wait(1);
session.prompt("The build is broken since this morning. Can you fix it?");
session.wait(3);
session.say("I'll run the build to see the error.");
const first = session.run("bun run build");
session.wait(4);
session.fail(first, buildError);
session.wait(5);
session.say("The build may have used an old cache, so I'll run it again.");
const second = session.run("bun run build");
session.wait(4);
session.fail(second, buildError);
session.wait(6);
const list = session.call("Glob", { pattern: "src/*.ts" });
session.wait(0.2);
session.complete(list, "src/books.ts\nsrc/filter.ts\nsrc/orders.ts");
session.wait(4);
const third = session.run("bun run build");
session.wait(4);
session.fail(third, buildError);
session.wait(5);
const fourth = session.run("bun run build");
session.wait(4);
session.fail(fourth, buildError);
session.wait(5);
session.say("The build still fails because src/orders.ts imports a file that does not exist.");

export const repeatedFailingCommand = session.events;
