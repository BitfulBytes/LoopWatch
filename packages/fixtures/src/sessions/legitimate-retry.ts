import { recordSession } from "../record-session.ts";
import { bookshop } from "../repositories.ts";

/**
 * Normal test-driven work, which no rule should flag. The same test command runs three times and
 * fails twice, but the code changes before each new run.
 */
const session = recordSession({
  id: "legitimate-retry",
  repository: bookshop,
  startedAt: "2026-12-09T14:00:00.000Z",
});

session.start();
session.wait(1);
session.prompt("Orders over 50 euros should ship for free. The test for it is already there.");
session.wait(4);
const first = session.run("bun test src/shipping.test.ts");
session.wait(2);
session.fail(
  first,
  "Exit code 1\n(fail) ships for free over 50 euros\n  Expected: 0\n  Received: 4.95\n\n5 pass\n1 fail",
);
session.wait(7);
session.edit(
  "src/shipping.ts",
  4,
  "  return STANDARD_RATE;",
  "  return total >= 50 ? 0 : STANDARD_RATE;",
);
session.wait(3);
const second = session.run("bun test src/shipping.test.ts");
session.wait(2);
session.fail(
  second,
  "Exit code 1\n(fail) charges shipping at exactly 50 euros\n  Expected: 4.95\n  Received: 0\n\n5 pass\n1 fail",
);
session.wait(6);
session.say("Exactly 50 euros should still pay for shipping.");
session.edit(
  "src/shipping.ts",
  4,
  "  return total >= 50 ? 0 : STANDARD_RATE;",
  "  return total > 50 ? 0 : STANDARD_RATE;",
);
session.wait(3);
const third = session.run("bun test src/shipping.test.ts");
session.wait(2);
session.complete(third, "6 pass\n0 fail\nRan 6 tests across 1 file. [1.18s]");
session.wait(4);
session.say("Orders over 50 euros no longer pay for shipping.");

export const legitimateRetry = session.events;
