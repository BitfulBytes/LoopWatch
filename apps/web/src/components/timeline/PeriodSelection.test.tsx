import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionEvent } from "./rows.ts";
import { Timeline } from "./Timeline.tsx";

const ROW_HEIGHT = 30;
/** The overview is this wide, so that one pixel is one second of the session below. */
const WIDTH = 100;

/** The test DOM has no layout. This gives the list room for two rows, and the overview a width. */
let layout: ReturnType<typeof spyOn>;
beforeEach(() => {
  layout = spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    const list = this.closest("ol");
    if (this.tagName !== "LI" || !list) return new DOMRect(0, 0, WIDTH, 2 * ROW_HEIGHT);
    const place = [...list.children].indexOf(this);
    const scrolled = list.parentElement?.scrollTop ?? 0;
    return new DOMRect(0, place * ROW_HEIGHT - scrolled, WIDTH, ROW_HEIGHT);
  });
});
afterEach(() => {
  cleanup();
  layout.mockRestore();
  window.location.hash = "";
});

const base = fixtures["clean-run"][0];
const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 12, 0, seconds)).toISOString();
let sequence = 0;
const event = (seconds: number, type: SessionEvent["type"], payload: object, callId?: string) => {
  sequence++;
  const id = `s:record-${sequence}:${type}`;
  const own = { id, sequence, occurredAt: at(seconds), callId: callId ?? null, type, payload };
  return { ...base, ...own } as SessionEvent;
};
const prompt = (seconds: number, text: string) => event(seconds, "prompt.submitted", { text });
const command = (from: number, waited: number, to: number, text: string, fails = false) => {
  const result = {
    output: "",
    durationMs: (to - from - waited) * 1000,
    approvalWaitMs: waited === 0 ? null : waited * 1000,
  };
  return [
    event(from, "tool.call.started", { tool: "Bash", input: {}, modelResponse: null }, text),
    event(from, "command.started", { command: text, cwd: null }, text),
    fails
      ? event(to, "tool.call.failed", { ...result, reason: "error" }, text)
      : event(to, "tool.call.completed", result, text),
  ];
};

/** 100 seconds long. */
const session = () => [
  prompt(0, "First"),
  ...command(10, 20, 40, "slow"),
  ...command(50, 0, 55, "broken", true),
  prompt(60, "Second"),
  ...command(70, 0, 75, "quick"),
  prompt(100, "Last"),
];
const timeline = (events: SessionEvent[]) => (
  <Timeline events={events.map((event, index) => ({ position: index + 1, event }))} />
);

const rows = () => screen.queryByRole("list", { name: "Timeline" })?.querySelectorAll("li") ?? [];
const texts = () => [...rows()].map((row) => row.children[2]?.textContent);
const row = (text: string) => {
  const found = [...rows()].find((row) => row.children[2]?.textContent === text);
  if (!found) throw new Error(`No row ${text}`);
  return found;
};
const overview = () => screen.getByRole("navigation", { name: "Run overview" });
const segment = (name: RegExp) => within(overview()).getByRole("link", { name });
const summary = () => screen.getByRole("region", { name: "Summary" }).textContent;
const slider = (name: string) => screen.getByRole("slider", { name });
const wholeSession = () => screen.queryByRole("button", { name: "Show whole session" });
const isHighlighted = (element: Element) =>
  /inset-shadow-primary|ring-foreground/.test(element.className);

function drag(element: Element, from: number, to: number, release = true) {
  const pointer = { button: 0, isPrimary: true, pointerId: 1, bubbles: true };
  fireEvent.pointerDown(element, { ...pointer, buttons: 1, clientX: from });
  fireEvent.pointerMove(element, { ...pointer, buttons: 1, clientX: to });
  if (release) fireEvent.pointerUp(element, { ...pointer, buttons: 0, clientX: to });
}
const lane = () => within(overview()).getByRole("list", { name: "Commands" });
const press = (name: string, key: string) => {
  fireEvent.keyDown(slider(name), { key });
  fireEvent.keyUp(slider(name), { key });
};

describe("highlight", () => {
  it("goes from a row to all its segments, by pointer and by focus", () => {
    render(timeline(session()));
    const parts = [segment(/Waited for you/), segment(/slow/)];
    fireEvent.mouseEnter(row("slow"));
    expect(parts.map(isHighlighted)).toEqual([true, true]);
    expect(isHighlighted(segment(/quick/))).toBe(false);
    fireEvent.mouseLeave(row("slow"));
    expect(parts.map(isHighlighted)).toEqual([false, false]);
    act(() => within(row("slow")).getByRole("link").focus());
    expect(parts.map(isHighlighted)).toEqual([true, true]);
  });

  it("goes from a segment to its row, without scrolling", () => {
    render(timeline(session()));
    const scrolled = spyOn(HTMLElement.prototype, "scrollIntoView");
    fireEvent.mouseEnter(segment(/quick/));
    expect([...rows()].filter(isHighlighted)).toEqual([row("quick")]);
    fireEvent.mouseLeave(segment(/quick/));
    expect([...rows()].filter(isHighlighted)).toEqual([]);
    act(() => segment(/quick/).focus());
    expect(isHighlighted(row("quick"))).toBe(true);
    expect(scrolled).not.toHaveBeenCalled();
    scrolled.mockRestore();
  });
});

describe("list position", () => {
  it("marks what the list shows, also after scrolling", () => {
    render(timeline(session()));
    const mark = () => overview().querySelector<HTMLElement>("[class*=border-x]")?.style;
    expect([mark()?.left, mark()?.width]).toEqual(["0%", "10%"]);
    const scroller = screen.getByRole("list", { name: "Timeline" }).parentElement as HTMLElement;
    scroller.scrollTop = 2 * ROW_HEIGHT;
    fireEvent.scroll(scroller);
    expect([mark()?.left, mark()?.width]).toEqual(["50%", "10%"]);
  });
});

describe("selecting a period", () => {
  it("shows only that period in the list, the counts, the summary and the lanes", () => {
    render(timeline(session()));
    drag(lane(), 65, 20);
    // The first command had already started.
    expect(texts()).toEqual(["slow", "broken", "Second"]);
    expect(screen.getByRole("button", { name: "All 3" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Command 2" })).toBeDefined();
    expect(summary()).toContain("1 of 2 steps failed");
    // It waited from 10 to 30 seconds, of which the period has half.
    expect(summary()).toContain("Waited 10s for you");
    expect(summary()).toMatch(/:00:20 – \d\d:01:05 \(45s\)/);
    expect(within(overview()).queryByRole("link", { name: /quick/ })).toBeNull();
    expect(segment(/broken/).style.width).toBe(`${(5 / 45) * 100}%`);
  });

  it("goes back to the whole session with the button and with Escape", () => {
    render(timeline(session()));
    const all = texts();
    drag(lane(), 45, 65);
    fireEvent.click(wholeSession() as HTMLElement);
    expect(texts()).toEqual(all);
    expect(wholeSession()).toBeNull();
    drag(lane(), 45, 65);
    expect(texts()).toEqual(["broken", "Second"]);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(texts()).toEqual(all);
  });

  it("does nothing until the pointer is released, and Escape stops it", () => {
    render(timeline(session()));
    const all = texts();
    drag(lane(), 45, 65, false);
    expect(texts()).toEqual(all);
    expect(summary()).toContain("(20s)");
    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.pointerUp(lane());
    expect(texts()).toEqual(all);
    expect(summary()).toContain("Took 1m 40s");
  });

  it("combines with the filter", () => {
    render(timeline(session()));
    drag(lane(), 45, 80);
    fireEvent.click(screen.getByRole("button", { name: "Command 2" }));
    expect(texts()).toEqual(["broken", "quick"]);
    fireEvent.click(screen.getByRole("button", { name: "Failures only 1" }));
    expect(texts()).toEqual(["broken"]);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(texts()).toEqual(["broken"]);
    expect(screen.getByRole("button", { name: "Failures only 1" })).toBeDefined();
  });

  it("opens a row on a click, but not at the end of a drag", () => {
    render(timeline(session()));
    const target = segment(/quick/);
    drag(target, 72, 74);
    expect(wholeSession()).toBeNull();
    fireEvent.click(target, { detail: 1 });
    expect(decodeURIComponent(window.location.hash)).toBe(`#${row("quick").id}`);
    window.location.hash = "";
    drag(target, 72, 90);
    expect(wholeSession()).not.toBeNull();
    fireEvent.click(segment(/quick/), { detail: 1 });
    expect(window.location.hash).toBe("");
    // Enter on a segment gives a click without a pointer.
    fireEvent.click(segment(/quick/), { detail: 0 });
    expect(window.location.hash).not.toBe("");
  });

  it("can be moved and resized", () => {
    render(timeline(session()));
    drag(lane(), 45, 65);
    drag(slider("Selected period"), 50, 60);
    expect(texts()).toEqual(["broken", "Second", "quick"]);
    drag(slider("Start of the period"), 55, 62);
    expect(texts()).toEqual(["quick"]);
    // No further than the end of the session.
    drag(slider("Selected period"), 70, 170);
    expect(summary()).toMatch(/:01:40 \(13s\)/);
    drag(slider("End of the period"), 100, 95);
    expect(summary()).toMatch(/:01:35 \(8s\)/);
    expect(screen.getByText("Nothing happened in this period")).toBeDefined();
  });

  it("can be resized right after it was moved, when the focus is still on it", () => {
    render(timeline(session()));
    drag(lane(), 45, 65);
    act(() => slider("Selected period").focus());
    const end = slider("End of the period");
    const pointer = { button: 0, isPrimary: true, pointerId: 1 };
    fireEvent.pointerDown(end, { ...pointer, buttons: 1, clientX: 65 });
    act(() => end.focus());
    fireEvent.pointerMove(end, { ...pointer, buttons: 1, clientX: 80 });
    fireEvent.pointerUp(end, { ...pointer, clientX: 80 });
    expect(texts()).toEqual(["broken", "Second", "quick"]);
  });

  it("can be done with the keyboard", () => {
    render(timeline(session()));
    expect(screen.queryByRole("slider", { name: "Selected period" })).toBeNull();
    for (let count = 0; count < 5; count++) press("Start of the period", "PageUp");
    // A tenth of what is left each time.
    expect(slider("Start of the period").getAttribute("aria-valuetext")).toMatch(/:00:40$/);
    press("End of the period", "PageDown");
    expect(texts()).toEqual(["broken", "Second", "quick"]);
    press("Selected period", "End");
    expect(slider("End of the period").getAttribute("aria-valuetext")).toMatch(/:01:40$/);
    slider("Selected period").focus();
    fireEvent.keyDown(slider("Selected period"), { key: "Escape" });
    expect(wholeSession()).toBeNull();
    expect(document.activeElement).toBe(slider("Start of the period"));
  });

  it("only changes the list when the key is released", () => {
    render(timeline(session()));
    const all = texts();
    fireEvent.keyDown(slider("Start of the period"), { key: "PageUp" });
    fireEvent.keyDown(slider("Start of the period"), { key: "PageUp" });
    expect(texts()).toEqual(all);
    fireEvent.keyUp(slider("Start of the period"), { key: "PageUp" });
    expect(texts()).toEqual(all.slice(1));
  });

  it("stays where it is when events arrive", () => {
    const events = session();
    const { rerender } = render(timeline(events));
    drag(lane(), 45, 65);
    const before = summary();
    rerender(timeline([...events, prompt(200, "Later")]));
    expect(texts()).toEqual(["broken", "Second"]);
    expect(summary()).toBe(before);
  });

  it("makes room for the gaps when those are asked for", () => {
    render(timeline([...session(), event(90, "unmapped", { recordType: "new" })]));
    drag(lane(), 45, 65);
    fireEvent.click(screen.getByRole("button", { name: "Show gaps" }));
    expect(rows()).toHaveLength(1);
    expect(wholeSession()).toBeNull();
  });
});
