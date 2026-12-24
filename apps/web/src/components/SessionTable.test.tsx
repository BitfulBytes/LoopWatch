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
  outcomeDetail: "1 file changed, +3 −1",
  firstPrompt: "Fix the build",
  failedSteps: 2,
  waitingMs: 21_000,
  segments: [
    { startMs: 0, durationMs: 50_000, kind: "failed" },
    { startMs: 10_000, durationMs: 20_000, kind: "step" },
    { startMs: 100_000, durationMs: 0, kind: "failed" },
  ],
};

const answered: SessionSummary = {
  id: "answered",
  status: "idle",
  startedAt: null,
  durationMs: null,
  outcome: "answered",
  outcomeReason: "Answered",
  outcomeDetail: null,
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
      "Failed on bun test · 1 file changed, +3 −1",
      "",
      "2",
      "21s",
      "1m 40s",
      "18 Dec 2020",
    ]);
    expect(row("Fix the build").title).toBe(
      "Failed on bun test · 1 file changed, +3 −1\nStarted 18 Dec 2020, 09:14",
    );
  });

  it("leaves out what is not known", () => {
    renderSessions(answered, failed);
    expect(cellTexts("Explain the schedule")).toEqual(["Answered", "", "", "", "", ""]);
    expect(row("Explain the schedule").querySelector("rect[data-kind]")).toBeNull();
  });

  it.each([
    ["interrupted", "Interrupted"],
    ["failed", "Failed"],
    ["working", "Working now"],
    ["ready", "Active, nothing running"],
    ["incomplete", "Incomplete"],
    ["tested", "Tests ran last without a failure"],
    ["changed", "Changed files"],
    ["ran-commands", "Ran commands"],
    ["answered", "Answered"],
  ] as const)("shows %s as an icon named %s", (outcome, label) => {
    renderSessions({ ...answered, outcome });
    expect(screen.getAllByRole("img").map((icon) => icon.getAttribute("aria-label"))).toEqual([
      label,
    ]);
  });

  it("gives every outcome its own shape, not only its own colour", () => {
    const outcomes = [
      "interrupted",
      "failed",
      "working",
      "ready",
      "incomplete",
      "tested",
      "changed",
      "ran-commands",
      "answered",
    ] as const;
    renderSessions(...outcomes.map((outcome) => ({ ...answered, id: outcome, outcome })));
    const shapes = screen.getAllByRole("img").map((icon) =>
      [...icon.querySelectorAll("circle, path, rect, line")]
        .map((part) =>
          [...part.attributes]
            .filter(({ name }) => name !== "class")
            .map(({ name, value }) => `${name}=${value}`)
            .join(" "),
        )
        .join("\n"),
    );
    expect(new Set(shapes).size).toBe(outcomes.length);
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
    const sessions = [{ ...answered, id: "other" }];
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
    renderSessions({ ...failed, waitingMs }, answered);
    expect(waited()).toBeNull();
    expect(cellTexts("Fix the build")).toEqual([
      "Failed on bun test · 1 file changed, +3 −1",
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
  const group = (path: string, id: string) => ({ path, sessions: [{ ...answered, id }] });

  it("groups the sessions, each repository with its count", () => {
    render(
      <SessionTable
        repositories={[
          { path: "/work/bookshop-api", sessions: [failed, answered] },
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
