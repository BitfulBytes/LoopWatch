import { afterEach, beforeEach, expect, it, type Mock, spyOn } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { KeepScrollPosition } from "./KeepScrollPosition.tsx";

const ROW_HEIGHT = 30;
const VISIBLE_HEIGHT = 90;
let layout: Mock<Element["getBoundingClientRect"]>;

/** The test DOM has no layout, so this places the rows below each other. */
beforeEach(() => {
  layout = spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    if (this.tagName === "MAIN") return new DOMRect(0, 0, 100, VISIBLE_HEIGHT);
    const index = [...document.querySelectorAll("a")].indexOf(this as HTMLAnchorElement);
    return new DOMRect(0, index * ROW_HEIGHT - scroller().scrollTop, 100, ROW_HEIGHT);
  });
});

afterEach(() => {
  cleanup();
  layout.mockRestore();
});

const scroller = () => screen.getByRole("main");

function page(...names: string[]) {
  return (
    <main>
      <KeepScrollPosition>
        <table>
          <tbody>
            {names.map((name) => (
              <tr key={name}>
                <td>
                  <a href={`/${name}`}>{name}</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </KeepScrollPosition>
    </main>
  );
}

it("holds the first visible row when one is added above it", () => {
  const { rerender } = render(page("a", "b", "c", "d", "e", "f"));
  scroller().scrollTop = 60;
  rerender(page("new", "a", "b", "c", "d", "e", "f"));
  expect(scroller().scrollTop).toBe(90);
});

it("holds the focused row when others move past it", () => {
  const { rerender } = render(page("a", "b", "c", "d", "e", "f"));
  scroller().scrollTop = 60;
  screen.getByRole("link", { name: "d" }).focus();
  rerender(page("a", "d", "b", "c", "e", "f"));
  expect(scroller().scrollTop).toBe(0);
  expect(document.activeElement?.textContent).toBe("d");
});

it("shows a new first row to someone at the top", () => {
  const { rerender } = render(page("a", "b", "c", "d"));
  rerender(page("new", "a", "b", "c", "d"));
  expect(scroller().scrollTop).toBe(0);
});
