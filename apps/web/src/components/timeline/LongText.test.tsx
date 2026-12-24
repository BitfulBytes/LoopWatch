import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionEvent } from "./rows.ts";
import { Timeline } from "./Timeline.tsx";

const LINE_HEIGHT = 18;
const LINE_LENGTH = 80;

/** The test DOM has no layout, so this gives a text the height it would have in a narrow column. */
function heightOf(element: HTMLElement): number {
  const inner = [...element.querySelectorAll("div")].filter((div) => !div.querySelector("div"));
  const lines = (inner.length > 0 ? inner : [element])
    .flatMap((block) => (block.textContent ?? "").split("\n"))
    .map((line) => Math.max(1, Math.ceil(line.length / LINE_LENGTH)));
  return lines.reduce((total, count) => total + count, 0) * LINE_HEIGHT;
}

let height: ReturnType<typeof spyOn>;
beforeEach(() => {
  document.body.style.lineHeight = `${LINE_HEIGHT}px`;
  height = spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return heightOf(this);
  });
});
afterEach(() => {
  cleanup();
  height.mockRestore();
  document.body.style.lineHeight = "";
  window.location.hash = "";
});

const timeline = (events: readonly SessionEvent[]) => (
  <Timeline events={events.map((event, index) => ({ position: index + 1, event }))} />
);
const longText = fixtures["long-text"];

const row = (text: RegExp) => {
  const found = screen.getAllByRole("listitem").find((item) => text.test(item.textContent ?? ""));
  if (!found) throw new Error(`No row has ${text}`);
  return found;
};
const button = (text: RegExp, name: string) => within(row(text)).queryByRole("button", { name });
const press = (text: RegExp, name: string) => {
  const found = button(text, name);
  if (!found) throw new Error(`No button ${name}`);
  fireEvent.click(found);
};
/** The heights that closed texts in the row are cut to. */
const limits = (text: RegExp) =>
  [...row(text).querySelectorAll<HTMLElement>("[style*=max-height]")].map(
    ({ style }) => style.maxHeight,
  );

describe("long text", () => {
  it("shortens many lines and one very long line, and keeps more of a prompt", () => {
    render(timeline(longText));
    expect(limits(/cat > src/)).toEqual(["6lh"]);
    expect(limits(/Relayed/)).toEqual(["6lh"]);
    expect(limits(/Not every shelf/)).toEqual(["6lh"]);
    expect(limits(/Prompt/)).toEqual(["12lh"]);
    // The command, and both ends of its error.
    expect(limits(/load-examples/)).toEqual(["6lh", "4lh", "4lh"]);
  });

  it("leaves a short text alone, also when hiding would only save one line", () => {
    const [message] = fixtures["clean-run"].filter(({ type }) => type === "assistant.message");
    if (message?.type !== "assistant.message") throw new Error("No message");
    const say = (lines: number) =>
      timeline([
        { ...message, payload: { ...message.payload, text: "line\n".repeat(lines).trim() } },
      ]);
    render(say(7));
    expect(button(/line/, "Show more")).toBeNull();
    cleanup();
    render(say(8));
    expect(button(/line/, "Show more")).not.toBeNull();
  });

  it("opens and closes without opening the details panel", () => {
    render(timeline(longText));
    const scrolled = spyOn(HTMLElement.prototype, "scrollIntoView");
    press(/cat > src/, "Show more");
    expect(limits(/cat > src/)).toEqual([]);
    expect(scrolled).not.toHaveBeenCalled();
    press(/cat > src/, "Show less");
    expect(limits(/cat > src/)).toEqual(["6lh"]);
    // Back to where the text starts.
    expect(scrolled).toHaveBeenCalledTimes(1);
    scrolled.mockRestore();
    expect(window.location.hash).toBe("");
  });

  it("can be opened with the keyboard, separately from the link of the row", () => {
    render(timeline(longText));
    const toggle = button(/cat > src/, "Show more");
    expect(toggle?.tagName).toBe("BUTTON");
    expect(toggle?.tabIndex).toBe(0);
    expect(toggle?.closest("a")).toBeNull();
    toggle?.focus();
    // A browser turns Enter and Space on a button into a click.
    if (toggle) fireEvent.click(toggle, { detail: 0 });
    expect(document.activeElement).toBe(button(/cat > src/, "Show less"));
  });

  it("shows the start and end of an output, and all of it once opened", () => {
    render(timeline(longText));
    const failed = /examples\.test\.ts/;
    expect(row(failed).textContent).toContain("src/examples.test.ts:");
    expect(row(failed).textContent).toContain("1 fail");
    expect(row(failed).textContent).not.toContain("example book 30");
    press(failed, "Show more");
    expect(row(failed).textContent).toContain("example book 30");
    expect(row(failed).textContent?.match(/1 fail/g)).toHaveLength(1);
  });

  it("stays open when an event arrives", () => {
    const { rerender } = render(timeline(longText.slice(0, -2)));
    press(/cat > src/, "Show more");
    rerender(timeline(longText));
    expect(button(/cat > src/, "Show less")).not.toBeNull();
    expect(button(/Not every shelf/, "Show more")).not.toBeNull();
  });

  it("still says what was attached to a long prompt", () => {
    render(timeline(longText));
    expect(
      within(row(/Prompt/))
        .getByText("1 image")
        .closest("[style*=max-height]"),
    ).toBeNull();
  });
});
