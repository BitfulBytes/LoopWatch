import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { SessionSummary } from "../use-session-list.ts";
import { SessionTable } from "./SessionTable.tsx";

const failed: SessionSummary = {
  id: "failed",
  status: "idle",
  startedAt: new Date(2020, 11, 18, 9, 14).toISOString(),
  durationMs: 100_000,
  outcome: "failed",
  outcomeReason: "Failed on bun test",
  firstPrompt: "Fix the build",
  failedSteps: 2,
  waitingMs: 21_000,
  segments: [
    { startMs: 0, durationMs: 50_000, kind: "failed" },
    { startMs: 10_000, durationMs: 20_000, kind: "step" },
    { startMs: 100_000, durationMs: 0, kind: "failed" },
  ],
};

const unknown: SessionSummary = {
  id: "unknown",
  status: "idle",
  startedAt: null,
  durationMs: null,
  outcome: "unknown",
  outcomeReason: "No commands were run",
  firstPrompt: "Explain the schedule",
  failedSteps: 0,
  waitingMs: null,
  segments: [],
};

function renderSessions(...sessions: SessionSummary[]) {
  render(<SessionTable repositories={[{ path: "/work/bookshop-api", sessions }]} />);
}

const row = (name: string) => screen.getByRole("row", { name: new RegExp(name) });
const cellTexts = (name: string) =>
  within(row(name))
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

afterEach(cleanup);

describe("a row", () => {
  it("shows the outcome, failures, waiting time, duration and start", () => {
    renderSessions(failed);
    expect(cellTexts("Fix the build")).toEqual([
      "Failed on bun test",
      "",
      "2",
      "21s",
      "1m 40s",
      "18 Dec 2020",
    ]);
    expect(row("Fix the build").title).toBe("Failed on bun test\nStarted 18 Dec 2020, 09:14");
  });

  it("leaves out what is not known", () => {
    renderSessions(unknown, failed);
    expect(cellTexts("Explain the schedule")).toEqual(["No commands were run", "", "", "", "", ""]);
    expect(row("Explain the schedule").querySelector("rect[data-kind]")).toBeNull();
  });

  it.each([
    ["Failed", failed],
    ["Interrupted", { ...unknown, outcome: "interrupted" }],
    ["Outcome unknown", unknown],
    ["Active", { ...unknown, status: "active" }],
    ["Active", { ...failed, status: "active" }],
  ] satisfies [string, SessionSummary][])("has the status %s", (label, session) => {
    renderSessions(session);
    expect(screen.getAllByRole("img").map((icon) => icon.getAttribute("aria-label"))).toEqual([
      label,
    ]);
  });

  it("draws failures over steps, and keeps short ones visible inside the strip", () => {
    renderSessions(failed);
    const drawn = [...row("Fix the build").querySelectorAll("rect[data-kind]")];
    expect(
      drawn.map((rect) => ["data-kind", "x", "width"].map((name) => rect.getAttribute(name))),
    ).toEqual([
      ["step", "100", "200"],
      ["failed", "0", "500"],
      ["failed", "995", "5"],
    ]);
  });
});

describe("the Waited column", () => {
  const waited = () => screen.queryByRole("columnheader", { name: "Waited" });

  it("is there for every session when one of them waited", () => {
    const sessions = [{ ...unknown, id: "other" }];
    render(
      <SessionTable
        repositories={[
          { path: "/work/recipe-box", sessions },
          { path: "/work/bookshop-api", sessions: [failed] },
        ]}
      />,
    );
    expect(waited()).not.toBeNull();
    expect(cellTexts("Explain the schedule")).toHaveLength(6);
  });

  it.each([null, 0])("is left out when no session waited (%p)", (waitingMs) => {
    renderSessions({ ...failed, waitingMs }, unknown);
    expect(waited()).toBeNull();
    expect(cellTexts("Fix the build")).toEqual([
      "Failed on bun test",
      "",
      "2",
      "1m 40s",
      "18 Dec 2020",
    ]);
    const heading = screen.getByRole("rowheader", { name: /bookshop-api/ });
    expect(heading.getAttribute("colspan")).toBe("6");
  });
});

describe("repositories", () => {
  const group = (path: string, id: string) => ({ path, sessions: [{ ...unknown, id }] });

  it("groups the sessions, each repository with its count", () => {
    render(
      <SessionTable
        repositories={[
          { path: "/work/bookshop-api", sessions: [failed, unknown] },
          group("/work/recipe-box", "other"),
        ]}
      />,
    );
    const headings = screen.getAllByRole("rowheader", { name: /bookshop-api|recipe-box/ });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "bookshop-api2",
      "recipe-box1",
    ]);
    expect(screen.queryByText("/work/recipe-box")).toBeNull();
  });

  it("shows the paths of repositories with the same name", () => {
    render(<SessionTable repositories={[group("/work/api", "a"), group("/play/api", "b")]} />);
    expect(screen.getByText("/work/api")).toBeDefined();
    expect(screen.getByText("/play/api")).toBeDefined();
  });
});
