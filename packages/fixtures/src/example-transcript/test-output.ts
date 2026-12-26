interface Suite {
  file: string;
  name: string;
  tests: string[];
}

interface Failure {
  /** The name of the test. */
  test: string;
  /** What the test runner says about it. */
  report: string;
}

export const dailySalesTests: Suite = {
  file: "tests/reports/daily-sales.test.ts",
  name: "dailySales",
  tests: [
    "adds up the orders of each day",
    "counts an evening order on the day it was placed in the shop",
  ],
};

export const weeklySalesTests: Suite = {
  file: "tests/reports/weekly-sales.test.ts",
  name: "weeklySales",
  tests: ["starts on the given Monday"],
};

/** The tests of the whole bookshop, apart from the ones that the session adds later. */
export const allTests: Suite[] = [
  {
    file: "tests/catalog/search.test.ts",
    name: "search",
    tests: [
      "finds a book by its title",
      "finds a book by its author",
      "finds a book by its ISBN",
      "ignores accents and capitals",
      "puts exact matches first",
      "returns nothing for an empty search",
      "shows 20 results per page",
      "says how many pages there are",
    ],
  },
  {
    file: "tests/catalog/stock.test.ts",
    name: "stock",
    tests: [
      "goes down when an order is placed",
      "goes up when an order is cancelled",
      "never goes below zero",
      "warns when three copies are left",
      "keeps reserved copies apart",
      "counts copies in every shop",
    ],
  },
  {
    file: "tests/catalog/prices.test.ts",
    name: "prices",
    tests: [
      "rounds to whole cents",
      "applies a discount once",
      "does not combine two discounts",
      "adds sales tax by state",
      "leaves tax out for gift cards",
      "shows the old price during a sale",
    ],
  },
  {
    file: "tests/customers/accounts.test.ts",
    name: "accounts",
    tests: [
      "creates an account",
      "refuses an email address that is taken",
      "accepts capitals in an email address",
      "sends a welcome message",
      "closes an account",
      "keeps orders of a closed account",
    ],
  },
  {
    file: "tests/customers/wish-list.test.ts",
    name: "wish list",
    tests: [
      "adds a book",
      "adds a book only once",
      "removes a book",
      "keeps the order in which books were added",
      "can be shared with a link",
      "hides books that are no longer sold",
    ],
  },
  {
    file: "tests/orders/basket.test.ts",
    name: "basket",
    tests: [
      "starts empty",
      "adds a book",
      "changes the number of copies",
      "removes a book when its number is zero",
      "adds up the total",
      "keeps its contents for 30 days",
      "refuses more copies than there are",
    ],
  },
  {
    file: "tests/orders/checkout.test.ts",
    name: "checkout",
    tests: [
      "places an order",
      "empties the basket",
      "needs a delivery address",
      "does not need an address for pickup",
      "refuses an empty basket",
      "sends a confirmation",
      "places an order only once when it is sent twice",
    ],
  },
  {
    file: "tests/orders/refunds.test.ts",
    name: "refunds",
    tests: [
      "refunds a whole order",
      "refunds one book",
      "refuses a refund after 60 days",
      "never refunds more than was paid",
      "puts the book back in stock",
    ],
  },
  {
    file: "tests/payments/cards.test.ts",
    name: "cards",
    tests: [
      "accepts a valid card",
      "refuses an expired card",
      "refuses a wrong security code",
      "stores only the last four digits",
      "tries again when the bank does not answer",
      "stops after three attempts",
    ],
  },
  {
    file: "tests/payments/gift-cards.test.ts",
    name: "gift cards",
    tests: [
      "pays a part of the order",
      "pays the whole order",
      "keeps what is left",
      "refuses a card that was used up",
      "works together with a credit card",
    ],
  },
  {
    file: "tests/shipping/rates.test.ts",
    name: "rates",
    tests: [
      "is free above 50 dollars",
      "goes by weight",
      "costs more for express",
      "has no express to Alaska",
      "is free for pickup",
    ],
  },
  {
    file: "tests/shipping/tracking.test.ts",
    name: "tracking",
    tests: [
      "shows the latest status",
      "shows every step",
      "says when a parcel is late",
      "does not show the address",
      "ends when the parcel arrives",
    ],
  },
  {
    file: "tests/api/list-orders.test.ts",
    name: "GET /orders",
    tests: ["returns every order", "returns the orders of one day"],
  },
  {
    file: "tests/exports/orders-csv.test.ts",
    name: "ordersCsv",
    tests: ["writes one line per order"],
  },
  dailySalesTests,
  weeklySalesTests,
];

/** What the test runner prints when it names every test. At most one of them fails. */
export function testOutput(suites: Suite[], seconds: number, failure?: Failure): string {
  const lines = suites.flatMap(({ file, name, tests }) =>
    tests.map((test) => `${test === failure?.test ? "×" : "✓"} ${file} > ${name} > ${test}`),
  );
  const failed = failure && lines.find((line) => line.startsWith("×"))?.slice(2);
  const rule = "⎯".repeat(8);
  const details = failure
    ? [`${rule} Failed Tests 1 ${rule}`, "", `FAIL ${failed}`, failure.report, ""]
    : [];
  return [...lines, "", ...details, totals(suites, seconds, failure ? 1 : 0)].join("\n");
}

/** What it prints with a dot for each test. */
export function shortTestOutput(suites: Suite[], seconds: number): string {
  return `${"·".repeat(countTests(suites))}\n\n${totals(suites, seconds, 0)}`;
}

function totals(suites: Suite[], seconds: number, failed: number): string {
  const count = (all: number) => {
    const parts = [failed > 0 && `${failed} failed`, all > failed && `${all - failed} passed`];
    return `${parts.filter(Boolean).join(" | ")} (${all})`;
  };
  return [
    `Test Files  ${count(suites.length)}`,
    `     Tests  ${count(countTests(suites))}`,
    `  Duration  ${seconds.toFixed(2)}s`,
  ].join("\n");
}

function countTests(suites: Suite[]): number {
  return suites.reduce((sum, { tests }) => sum + tests.length, 0);
}
