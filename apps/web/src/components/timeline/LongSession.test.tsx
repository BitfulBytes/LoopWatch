import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { eventHash } from "@/routes.ts";
import type { SessionEvent } from "./rows.ts";
import { Timeline } from "./Timeline.tsx";

const LENGTH = 1200;
const messages = Array.from({ length: LENGTH }, (_, index) => ({
  ...fixtures["clean-run"][0],
  id: `s:record-${index}:assistant.message`,
  sequence: index,
  occurredAt: new Date(Date.UTC(2026, 0, 1, 12, 0, index)).toISOString(),
  callId: null,
  type: "assistant.message",
  payload: { text: `Message ${index}`, modelResponse: null, error: null },
})) as SessionEvent[];
const idOf = (index: number) => messages[index]?.id ?? "";

const rows = () => screen.getByRole("list", { name: "Timeline" }).children;
const segments = () => screen.getByRole("list", { name: "Messages" }).querySelectorAll("a");

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("a long session", () => {
  it("shows its start at once, and then the rest", async () => {
    render(<Timeline events={messages} />);
    expect(rows()).toHaveLength(500);
    expect(segments()).toHaveLength(500);
    expect(screen.getByText("Showing the rest…")).toBeDefined();
    // What it adds up to does not wait.
    expect(screen.getByRole("button", { name: `All ${LENGTH}` })).toBeDefined();
    await waitFor(() => expect(rows()).toHaveLength(LENGTH));
    expect(segments()).toHaveLength(LENGTH);
    expect(screen.queryByText("Showing the rest…")).toBeNull();
  });

  it("goes to the event that the address names once its row is there, and only once", async () => {
    window.history.replaceState(null, "", eventHash(idOf(LENGTH - 1)));
    const scrolled = spyOn(HTMLElement.prototype, "scrollIntoView");
    render(<Timeline events={messages} />);
    expect(screen.getByRole("complementary", { name: "Event details" })).toBeDefined();
    expect(scrolled).not.toHaveBeenCalled();
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    expect(scrolled.mock.contexts.map((row) => (row as Element).id)).toEqual([idOf(LENGTH - 1)]);

    // Drawn again, but the reader may be somewhere else by now.
    fireEvent.click(screen.getByRole("button", { name: /^Message / }));
    expect(rows()).toHaveLength(500);
    await waitFor(() => expect(rows()).toHaveLength(LENGTH));
    expect(scrolled).toHaveBeenCalledTimes(1);
    scrolled.mockRestore();
  });

  it("keeps the reader's place when going back to the whole session", async () => {
    render(<Timeline events={messages} />);
    await waitFor(() => expect(rows()).toHaveLength(LENGTH));
    // Each press takes a tenth of what is left.
    const start = () => screen.getByRole("slider", { name: "Start of the period" });
    for (let count = 0; count < 10; count++) {
      fireEvent.keyDown(start(), { key: "PageUp" });
      fireEvent.keyUp(start(), { key: "PageUp" });
    }
    // All of this late period at once, in the list and in the overview.
    const { length } = rows();
    expect(length).toBeGreaterThan(0);
    expect(segments()).toHaveLength(length);
    expect(length).toBeLessThan(LENGTH - 500);
    const scrolled = spyOn(HTMLElement.prototype, "scrollIntoView");
    fireEvent.click(screen.getByRole("button", { name: "Show whole session" }));
    // Without a layout, the last row counts as the one in view. It cannot wait for those before it.
    expect(rows()).toHaveLength(LENGTH);
    expect(scrolled.mock.contexts.map((row) => (row as Element).id)).toEqual([idOf(LENGTH - 1)]);
    scrolled.mockRestore();
  });
});

it("leaves a click that opens a new tab to the browser", () => {
  render(<Timeline events={messages.slice(0, 2)} />);
  const link = rows()[1]?.querySelector("a") as Element;
  expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
  expect(fireEvent.click(link)).toBe(false);
  expect(window.location.hash).toBe(eventHash(idOf(1)));
});
