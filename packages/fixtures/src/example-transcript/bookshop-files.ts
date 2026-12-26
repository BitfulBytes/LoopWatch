/**
 * The files of an invented bookshop that the example session reads or changes. The bug is real: this code
 * does what the session says about it.
 */
export const bookshopFiles = {
  "src/settings.ts": `export const settings = {
  shopName: "Corner Bookshop",
  currency: "USD",
  /** Where the shop is. Opening hours and delivery times are in this time zone. */
  timeZone: "America/New_York",
};
`,

  "src/orders/order.ts": `export interface Order {
  id: string;
  placedAt: Date;
  /** In cents. */
  total: number;
}
`,

  "src/reports/day.ts": `/** The day of a moment, as YYYY-MM-DD. */
export function dayOf(moment: Date): string {
  return moment.toISOString().slice(0, 10);
}
`,

  "src/reports/daily-sales.ts": `import type { Order } from "../orders/order.ts";
import { dayOf } from "./day.ts";

export interface DailySales {
  day: string;
  orders: number;
  /** In cents. */
  total: number;
}

/** Sales per day, oldest first. Days without orders are left out. */
export function dailySales(orders: Order[]): DailySales[] {
  const days = new Map<string, DailySales>();
  for (const order of orders) {
    const day = dayOf(order.placedAt);
    const sales = days.get(day) ?? { day, orders: 0, total: 0 };
    sales.orders += 1;
    sales.total += order.total;
    days.set(day, sales);
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}
`,

  "src/reports/weekly-sales.ts": `import type { Order } from "../orders/order.ts";
import { type DailySales, dailySales } from "./daily-sales.ts";
import { dayOf } from "./day.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Seven days of sales, starting on \`monday\` (YYYY-MM-DD). Days without orders are zero. */
export function weeklySales(orders: Order[], monday: string): DailySales[] {
  const sales = new Map(dailySales(orders).map((day) => [day.day, day]));
  return weekFrom(monday).map((day) => sales.get(day) ?? { day, orders: 0, total: 0 });
}

function weekFrom(monday: string): string[] {
  const start = Date.parse(\`\${monday}T00:00:00Z\`);
  return Array.from({ length: 7 }, (_, index) => dayOf(new Date(start + index * DAY_MS)));
}
`,

  "src/exports/orders-csv.ts": `import type { Order } from "../orders/order.ts";

/** One line per order, for the bookkeeper. */
export function ordersCsv(orders: Order[]): string {
  const lines = orders.map((order) => {
    const day = order.placedAt.toISOString().slice(0, 10);
    return \`\${order.id},\${day},\${(order.total / 100).toFixed(2)}\`;
  });
  return ["order,day,total", ...lines].join("\\n");
}
`,

  "src/api/list-orders.ts": `import type { Order } from "../orders/order.ts";

/** Handles \`GET /orders?day=2026-11-30\`. Without a day, it returns every order. */
export function listOrders(orders: Order[], query: { day?: string }): Order[] {
  const { day } = query;
  if (day === undefined) return orders;
  return orders.filter((order) => order.placedAt.toISOString().startsWith(day));
}
`,

  "tests/reports/daily-sales.test.ts": `import { describe, expect, it } from "vitest";
import { dailySales } from "../../src/reports/daily-sales.ts";

const order = (placedAt: string, total: number) => ({
  id: "order-1",
  placedAt: new Date(placedAt),
  total,
});

describe("dailySales", () => {
  it("adds up the orders of each day", () => {
    const orders = [order("2026-11-30T15:00:00Z", 1250), order("2026-11-30T17:30:00Z", 900)];
    expect(dailySales(orders)).toEqual([{ day: "2026-11-30", orders: 2, total: 2150 }]);
  });
});
`,

  "tests/reports/weekly-sales.test.ts": `import { describe, expect, it } from "vitest";
import { weeklySales } from "../../src/reports/weekly-sales.ts";

describe("weeklySales", () => {
  it("starts on the given Monday", () => {
    const days = weeklySales([], "2026-11-23").map(({ day }) => day);
    expect(days[0]).toBe("2026-11-23");
    expect(days[6]).toBe("2026-11-29");
  });
});
`,

  "tests/exports/orders-csv.test.ts": `import { describe, expect, it } from "vitest";
import { ordersCsv } from "../../src/exports/orders-csv.ts";

describe("ordersCsv", () => {
  it("writes one line per order", () => {
    const orders = [{ id: "order-1", placedAt: new Date("2026-11-30T15:00:00Z"), total: 1250 }];
    expect(ordersCsv(orders)).toBe("order,day,total\\norder-1,2026-11-30,12.50");
  });
});
`,

  "tests/api/list-orders.test.ts": `import { describe, expect, it } from "vitest";
import { listOrders } from "../../src/api/list-orders.ts";

const orders = [
  { id: "order-1", placedAt: new Date("2026-11-29T15:00:00Z"), total: 1250 },
  { id: "order-2", placedAt: new Date("2026-11-30T15:00:00Z"), total: 900 },
];

describe("GET /orders", () => {
  it("returns every order", () => {
    expect(listOrders(orders, {})).toHaveLength(2);
  });

  it("returns the orders of one day", () => {
    expect(listOrders(orders, { day: "2026-11-30" })).toEqual([orders[1]]);
  });
});
`,

  "CHANGELOG.md": `# Changelog

## Unreleased

### Added

- Search books by ISBN.

## 2.7.1

### Fixed

- Refunds no longer count as sales.
`,
};
