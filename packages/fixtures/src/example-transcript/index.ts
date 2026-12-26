import { bookshopFiles } from "./bookshop-files.ts";
import {
  allTests,
  dailySalesTests,
  shortTestOutput,
  testOutput,
  weeklySalesTests,
} from "./test-output.ts";
import { createTranscript, type TranscriptFile } from "./transcript-writer.ts";

/**
 * The example that anyone can open on the site: an invented session, as the files Claude Code would have
 * written. It is read like anyone's own files, so it needs no code of its own to be shown.
 *
 * A shop's sales report puts evening orders on the wrong day. The agent writes a failing test, fixes the
 * bug, breaks another report with that and fixes it too, while a subagent looks for the same mistake
 * elsewhere. At the end it waits for the user to allow a push.
 */
export const exampleTranscript: TranscriptFile[] = writeSession();

function writeSession(): TranscriptFile[] {
  const session = createTranscript({
    sessionId: "3f6b1c52-8d0e-4a97-b1e4-5c2a7d90e816",
    cwd: "/work/bookshop-api",
    branch: "main",
    startedAt: "2026-12-03T15:12:00.000Z",
    model: "claude-opus-5-6",
    files: bookshopFiles,
  });
  const { main, wait } = session;

  /** The agent runs a command that nobody has to allow. */
  function run(command: string, description: string, seconds: number, output: string) {
    const running = main.startCommand(command, description);
    wait(seconds);
    main.finishCommand(running, output);
  }

  // Find the bug.
  main.prompt(
    "Late evening orders show up under the wrong day in the daily sales report.\n\n" +
      "Yesterday's order from 9:40 pm is listed under today. Can you find out why and fix it? " +
      "Please add a test for it too.",
  );
  wait(12);
  main.say("I'll start with how the report decides which day an order belongs to.");
  wait(1);
  main.grep("dailySales|dayOf", "src");
  wait(10);
  main.read("src/reports/daily-sales.ts", "src/reports/day.ts");
  wait(15);
  main.read("src/settings.ts", "tests/reports/daily-sales.test.ts");
  wait(27);
  main.say(
    "Found it. `dayOf` takes the day from `toISOString()`, which is always in UTC. The shop is in New York, " +
      "and by UTC an order from 9:40 pm is already on the next day. The tests only use orders from the middle of the day, " +
      "so they never noticed.\n\nI'll write a test with your order first, to see it fail.",
  );
  wait(20);

  // Show it with a test, and fix it.
  main.edit(
    "tests/reports/daily-sales.test.ts",
    `orders: 2, total: 2150 }]);
  });
`,
    `orders: 2, total: 2150 }]);
  });

  it("counts an evening order on the day it was placed in the shop", () => {
    // 9:40 pm on December 2 in New York.
    const orders = [order("2026-12-03T02:40:00Z", 1800)];
    expect(dailySales(orders)).toEqual([{ day: "2026-12-02", orders: 1, total: 1800 }]);
  });
`,
  );
  wait(8);
  const firstTest = main.startCommand(
    "npm test -- tests/reports/daily-sales.test.ts",
    "Run the daily sales tests",
  );
  wait(4);
  main.failCommand(
    firstTest,
    1,
    testOutput([dailySalesTests], 1.21, {
      test: "counts an evening order on the day it was placed in the shop",
      report: `AssertionError: expected [ { day: '2026-12-03', …(2) } ] to deeply equal [ { day: '2026-12-02', …(2) } ]

- Expected
+ Received

  [
    {
-     "day": "2026-12-02",
+     "day": "2026-12-03",
      "orders": 1,
      "total": 1800,
    },
  ]

❯ tests/reports/daily-sales.test.ts:19:32`,
    }),
  );
  wait(14);
  main.say(
    "That is your bug. Now `dayOf` has to use the shop's time zone, which is in the settings.",
  );
  wait(15);
  main.edit(
    "src/reports/day.ts",
    "/** The day of a moment, as YYYY-MM-DD. */",
    `import { settings } from "../settings.ts";

const shopDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: settings.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day of a moment in the shop's time zone, as YYYY-MM-DD. */`,
  );
  wait(9);
  main.edit("src/reports/day.ts", "moment.toISOString().slice(0, 10)", "shopDay.format(moment)");
  wait(4);
  run(
    "npm test -- tests/reports/daily-sales.test.ts",
    "Run the daily sales tests",
    4,
    testOutput([dailySalesTests], 1.18),
  );
  wait(17);

  // Run all tests while a subagent looks for the same mistake.
  main.say(
    "The report is right now. The same mistake could be in other places, so a subagent will look for it while " +
      "I run all tests.",
  );
  wait(3);
  const search = main.call("Agent", {
    description: "Find other days taken in UTC",
    subagent_type: "Explore",
    prompt:
      "In /work/bookshop-api, `dayOf` in src/reports/day.ts used to take the day of an order in UTC. It now uses " +
      "the shop's time zone. Find other code that takes a day from a moment in UTC, such as with toISOString() " +
      "or getUTCDate(). Say for each place whether it is wrong for an order at 9:40 pm in New York, and whether " +
      "a test covers it. Do not change any files.",
  });
  wait(2);
  const allTestsRun = main.startCommand("npm test", "Run all tests");
  const subagent = session.launch(search);
  wait(10);
  subagent.grep("toISOString", "src");
  wait(4);
  subagent.grep("getUTC|setUTC|getDate\\(", "src");
  wait(15);
  main.failCommand(
    allTestsRun,
    1,
    testOutput(allTests, 27.86, {
      test: "starts on the given Monday",
      report: `AssertionError: expected '2026-11-22' to be '2026-11-23' // Object.is equality

Expected: "2026-11-23"
Received: "2026-11-22"

❯ tests/reports/weekly-sales.test.ts:7:21`,
    }),
  );
  wait(3);
  subagent.read("src/exports/orders-csv.ts", "src/api/list-orders.ts");
  wait(24);
  subagent.say(
    "Both take the day of an order in UTC. Next, who else uses `dayOf`, and what the tests cover.",
  );
  wait(2);
  subagent.grep("dayOf", "src");
  wait(12);
  subagent.read("src/reports/weekly-sales.ts");
  wait(19);
  subagent.read("tests/exports/orders-csv.test.ts", "tests/api/list-orders.test.ts");
  wait(32);
  const findings =
    "Two more places take the day of an order in UTC. Both are wrong for an order at 9:40 pm:\n\n" +
    "1. `src/exports/orders-csv.ts`, line 6: the day in the bookkeeper's file.\n" +
    "2. `src/api/list-orders.ts`, line 7: the filter of `GET /orders?day=`.\n\n" +
    "Their tests only use orders from 10 am, so they pass either way.\n\n" +
    "`src/reports/weekly-sales.ts` is a different case. It uses `dayOf` for days that start at midnight in UTC. " +
    "With the shop's time zone, each of those becomes the day before.";
  subagent.say(findings);
  wait(1);
  main.finish(search, [{ type: "text", text: findings }], {
    status: "completed",
    prompt: search.input.prompt,
    content: [{ type: "text", text: findings }],
  });
  wait(22);

  // Fix what the first fix broke.
  main.say(
    "Good that I ran everything, because my change broke the weekly report: its weeks now start on Sunday. " +
      "The subagent found the reason, and two more places with your bug. I'll fix the weekly report first.",
  );
  wait(3);
  main.read("src/reports/weekly-sales.ts", "tests/reports/weekly-sales.test.ts");
  wait(26);
  main.edit(
    "src/reports/weekly-sales.ts",
    `  return Array.from({ length: 7 }, (_, index) => dayOf(new Date(start + index * DAY_MS)));
`,
    `  // These are days on a calendar, not moments, so the shop's time zone plays no part.
  return Array.from({ length: 7 }, (_, index) =>
    new Date(start + index * DAY_MS).toISOString().slice(0, 10),
  );
`,
  );
  wait(8);
  run(
    "npm test -- tests/reports",
    "Run the report tests",
    4,
    testOutput([dailySalesTests, weeklySalesTests], 1.33),
  );
  wait(15);

  // Fix the two places that the subagent found.
  main.say("Both reports are right. Now the file for the bookkeeper and the order filter.");
  wait(2);
  main.read("src/exports/orders-csv.ts", "src/api/list-orders.ts");
  wait(14);
  const importOrder = `import type { Order } from "../orders/order.ts";\n`;
  const importDayOf = `${importOrder}import { dayOf } from "../reports/day.ts";\n`;
  main.edit("src/exports/orders-csv.ts", importOrder, importDayOf);
  wait(4);
  main.edit(
    "src/exports/orders-csv.ts",
    "order.placedAt.toISOString().slice(0, 10)",
    "dayOf(order.placedAt)",
  );
  wait(8);
  main.edit("src/api/list-orders.ts", importOrder, importDayOf);
  wait(4);
  main.edit(
    "src/api/list-orders.ts",
    "order.placedAt.toISOString().startsWith(day)",
    "dayOf(order.placedAt) === day",
  );
  wait(10);
  main.read("tests/exports/orders-csv.test.ts", "tests/api/list-orders.test.ts");
  wait(24);
  main.edit(
    "tests/exports/orders-csv.test.ts",
    `2026-11-30,12.50");
  });
`,
    `2026-11-30,12.50");
  });

  it("uses the day in the shop", () => {
    const orders = [{ id: "order-1", placedAt: new Date("2026-12-03T02:40:00Z"), total: 1800 }];
    expect(ordersCsv(orders)).toContain("order-1,2026-12-02,18.00");
  });
`,
  );
  wait(15);
  main.edit(
    "tests/api/list-orders.test.ts",
    `{ day: "2026-11-30" })).toEqual([orders[1]]);
  });
`,
    `{ day: "2026-11-30" })).toEqual([orders[1]]);
  });

  it("uses the day in the shop", () => {
    const evening = { id: "order-3", placedAt: new Date("2026-12-03T02:40:00Z"), total: 1800 };
    expect(listOrders([evening], { day: "2026-12-02" })).toEqual([evening]);
    expect(listOrders([evening], { day: "2026-12-03" })).toEqual([]);
  });
`,
  );
  wait(8);
  const finalTests = allTests.map((suite) =>
    suite.name === "ordersCsv" || suite.name === "GET /orders"
      ? { ...suite, tests: [...suite.tests, "uses the day in the shop"] }
      : suite,
  );
  run(
    "npm test -- tests/exports tests/api",
    "Run the export and API tests",
    4,
    testOutput(
      finalTests.filter(({ file }) => /^tests\/(exports|api)\//.test(file)),
      1.27,
    ),
  );
  wait(10);
  const typecheck = main.startCommand("npm run typecheck", "Check the types");
  wait(9);
  main.failCommand(
    typecheck,
    2,
    "src/reports/weekly-sales.ts(3,10): error TS6133: 'dayOf' is declared but its value is never read.",
  );
  wait(8);
  main.edit("src/reports/weekly-sales.ts", `import { dayOf } from "./day.ts";\n`, "");
  wait(4);
  run("npm run typecheck", "Check the types again", 8, "");
  wait(4);
  run(
    "npx vitest run --reporter=dot",
    "Run all tests, with short output",
    28,
    shortTestOutput(finalTests, 27.41),
  );
  wait(8);
  run(
    "git diff --stat",
    "List the changed files",
    0.2,
    ` src/api/list-orders.ts            |  3 ++-
 src/exports/orders-csv.ts         |  3 ++-
 src/reports/day.ts                | 13 +++++++++++--
 src/reports/weekly-sales.ts       |  6 ++++--
 tests/api/list-orders.test.ts     |  6 ++++++
 tests/exports/orders-csv.test.ts  |  5 +++++
 tests/reports/daily-sales.test.ts |  6 ++++++
 7 files changed, 36 insertions(+), 6 deletions(-)`,
  );
  wait(24);
  main.say(
    "Evening orders are now listed under the day they were placed in the shop.\n\n" +
      "- Cause: days were taken in UTC, which is hours ahead of New York. Orders after 7 pm (8 pm in summer) moved to the next day.\n" +
      "- Same mistake, also fixed: the bookkeeper's CSV file, and `GET /orders?day=`.\n" +
      "- Broken on the way: my first fix moved the weekly report's Monday to Sunday. The existing test caught it.\n" +
      "- Tests: three new ones with your 9:40 pm order. All tests and the type check pass.\n\n" +
      "CSV files that you sent to the bookkeeper earlier still have the old days.",
  );

  // The user reads it, and asks for the rest.
  wait(3.5 * 60);
  main.prompt(
    "Great, I'll send the bookkeeper a new file. Can you add this to the changelog and push it to a branch?",
  );
  wait(10);
  main.read("CHANGELOG.md");
  wait(15);
  main.edit(
    "CHANGELOG.md",
    `- Search books by ISBN.
`,
    `- Search books by ISBN.

### Fixed

- Evening orders are listed under the day they were placed in the shop, in the daily report, the CSV
  export and the order filter.
`,
  );
  wait(12);
  run(
    "git switch -c fix-evening-orders",
    "Create a branch",
    0.3,
    "Switched to a new branch 'fix-evening-orders'",
  );
  session.switchBranch("fix-evening-orders");
  wait(10);
  run(
    'git commit -am "Use the shop\'s time zone for the day of an order"',
    "Commit the changes",
    1,
    `[fix-evening-orders 7c1e04b] Use the shop's time zone for the day of an order
 8 files changed, 41 insertions(+), 6 deletions(-)`,
  );
  wait(8);
  const push = main.startCommand("git push -u origin fix-evening-orders", "Push the branch");
  wait(2 * 60 + 25);
  main.approve(push);
  wait(3);
  main.finishCommand(
    push,
    `To git.example.com:bookshop/bookshop-api.git
 * [new branch]      fix-evening-orders -> fix-evening-orders
branch 'fix-evening-orders' set up to track 'origin/fix-evening-orders'.`,
  );
  wait(10);
  main.say(
    "The fix and the changelog are on the branch `fix-evening-orders`, in one commit. It is ready for a pull request.",
  );

  return session.transcripts();
}
