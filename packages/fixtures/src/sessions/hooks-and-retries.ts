import { recordSession } from "../record-session.ts";
import { bookshop } from "../repositories.ts";

/**
 * What happens around the agent's own work: hooks that fail, are cancelled or block something, model
 * requests that are tried again, a goal with its checks, and a prompt from a schedule.
 */
const session = recordSession({
  id: "hooks-and-retries",
  repository: bookshop,
  startedAt: "2026-12-10T08:30:00.000Z",
});

const goal = "The order page shows a total";
const lintHook = "example-lint --changed";
const lintFailure = {
  command: lintHook,
  exitCode: 127,
  output: "Failed with non-blocking status code: /bin/sh: example-lint: command not found",
};

session.start();
session.hookFailed("SessionStart", {
  command: "load-notes",
  reason: "timed-out",
  durationMs: 5000,
});
session.hookFailed("SessionStart", {
  command: "load-tasks",
  reason: "timed-out",
  durationMs: 5000,
});
session.goal("set", goal);
session.wait(1);
session.prompt("Show the total on the order page.");
session.wait(2);
session.requestFailed(1, "Overloaded", 529);
session.wait(1);
session.requestFailed(2, "Overloaded", 529);
session.wait(2);
session.requestFailed(3, "Connection dropped (ECONNRESET)");
session.wait(4);
session.say("I'll add the total below the list of books.");
const env = session.run("cat .env");
session.wait(0.1);
session.hookBlocked("PreToolUse", "guard-secrets", "Reading .env would expose secrets", env);
session.wait(0.1);
session.fail(env, "Reading .env would expose secrets", "refused");
session.wait(3);
const edit = session.call("Edit", {
  file_path: `${bookshop.path}/src/orders.ts`,
  old_string: "return books;",
  new_string: "return { books, total: sum(books) };",
});
session.wait(0.3);
session.complete(edit, "The file src/orders.ts has been updated.", {
  path: `${bookshop.path}/src/orders.ts`,
  operation: "modified",
  diff: "@@ -21 +21 @@\n-return books;\n+return { books, total: sum(books) };",
});
session.hookFailed("PostToolUse", lintFailure, edit);
session.wait(3);
session.say("The order page now shows the total.");
session.wait(1);
session.goal("not-reached", goal, "The tests have not been run since the last change.");
session.hookBlocked("Stop", "require-tests", "Run the tests before you stop.");
session.wait(4);
const test = session.run("bun test src/orders.test.ts");
session.hookFailed("PreToolUse", { reason: "cancelled", durationMs: 3000 }, test);
session.hookFailed("PreToolUse", { reason: "cancelled", durationMs: 3000 }, test);
session.wait(2);
session.complete(test, "4 pass\n0 fail");
session.wait(3);
session.say("All 4 tests pass.");
session.wait(1);
session.goal("reached", goal, "The page shows the total, and its tests pass.");
session.wait(1800);
session.automaticPrompt("/loop check if the build is still green");
session.wait(3);
session.say("The build is still green.");

export const hooksAndRetries = session.events;
