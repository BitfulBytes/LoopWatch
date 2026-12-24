import { afterEach, beforeEach, expect, it, spyOn } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { useHighlightChanges } from "./use-highlight-changes.ts";

/** What was animated: the element, and whether it faded in. */
let played: { id: string; fadesIn: boolean; cancelled: boolean }[] = [];
let animate: ReturnType<typeof spyOn>;
let media: ReturnType<typeof spyOn>;
let now: ReturnType<typeof spyOn>;
let lessMotion = false;
let time = 0;

beforeEach(() => {
  played = [];
  lessMotion = false;
  time = 0;
  now = spyOn(performance, "now").mockImplementation(() => time);
  media = spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({ matches: lessMotion && query.includes("reduced-motion") }) as MediaQueryList,
  );
  animate = spyOn(Element.prototype, "animate").mockImplementation(function (
    this: Element,
    keyframes: Keyframe[],
  ) {
    const entry = { id: this.id, fadesIn: keyframes[0]?.opacity === 0, cancelled: false };
    played.push(entry);
    return { cancel: () => (entry.cancelled = true) } as unknown as Animation;
  });
});
afterEach(() => {
  cleanup();
  for (const spy of [animate, media, now]) spy.mockRestore();
});

function List({ versions, hidden }: { versions: Map<string, number>; hidden?: string }) {
  useHighlightChanges(versions);
  return [...versions.keys()].filter((id) => id !== hidden).map((id) => <p key={id} id={id} />);
}
const list = (versions: Record<string, number>, hidden?: string) => (
  <List versions={new Map(Object.entries(versions))} hidden={hidden} />
);
const summary = () => played.map(({ id, fadesIn }) => `${id} ${fadesIn ? "new" : "changed"}`);

it("highlights what is new or changed, but nothing at first", () => {
  const { rerender } = render(list({ a: 1, b: 1 }));
  expect(played).toEqual([]);
  rerender(list({ a: 1, b: 2, c: 1 }));
  expect(summary()).toEqual(["b changed", "c new"]);
});

it("leaves alone what a filter hid when it arrived", () => {
  const { rerender } = render(list({ a: 1 }));
  rerender(list({ a: 1, b: 1 }, "b"));
  rerender(list({ a: 1, b: 1 }));
  expect(played).toEqual([]);
});

it("plays once for changes right after each other, and again later", () => {
  const { rerender } = render(list({ a: 1 }));
  rerender(list({ a: 2 }));
  rerender(list({ a: 3 }));
  expect(played).toHaveLength(1);
  time = 1000;
  rerender(list({ a: 4 }));
  expect(played).toHaveLength(2);
});

it("stops when many arrive one by one, and when they arrive together", () => {
  const ids = (count: number) =>
    Object.fromEntries(Array.from({ length: count }, (_, index) => [`e${index}`, 1]));
  const { rerender } = render(list(ids(1)));
  for (let count = 2; count <= 20; count++) rerender(list(ids(count)));
  expect(played.length).toBeLessThanOrEqual(5);
  expect(played.every(({ cancelled }) => cancelled)).toBe(true);

  played = [];
  time = 1000;
  rerender(list(ids(60)));
  expect(played.every(({ cancelled }) => cancelled)).toBe(true);
});

it("does nothing for people who asked for less motion", () => {
  lessMotion = true;
  const { rerender } = render(list({ a: 1 }));
  rerender(list({ a: 2, b: 1 }));
  expect(played).toEqual([]);
});
