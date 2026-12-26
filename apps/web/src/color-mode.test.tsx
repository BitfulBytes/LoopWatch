import { afterEach, beforeEach, expect, it, spyOn } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App } from "./App.tsx";

const html = await Bun.file(`${import.meta.dir}/../index.html`).text();
/** What the page runs before its first paint. */
const beforePaint = /<script>(.*?)<\/script>/s.exec(html)?.[1] ?? "";

const { device } = (
  window as unknown as { happyDOM: { settings: { device: { prefersColorScheme: string } } } }
).happyDOM.settings;

const isDark = () => document.documentElement.classList.contains("dark");
const button = (mode: string) => screen.getByRole("button", { name: `Switch to ${mode} mode` });

function setSystem(mode: "light" | "dark") {
  device.prefersColorScheme = mode;
  // Makes happy-dom look at its media queries again.
  act(() => window.dispatchEvent(new Event("resize")));
}

/** Loads the page as a new visit does. */
function load() {
  cleanup();
  document.documentElement.className = "";
  new Function(beforePaint)();
  render(<App />);
}

function reset() {
  cleanup();
  localStorage.clear();
  setSystem("light");
  document.documentElement.className = "";
}
beforeEach(reset);
afterEach(reset);

it("follows the system setting by default, also when that changes", () => {
  load();
  expect(isDark()).toBe(false);
  expect(button("dark")).toBeDefined();
  setSystem("dark");
  expect(isDark()).toBe(true);
  expect(button("light")).toBeDefined();
  load();
  expect(isDark()).toBe(true);
  expect(localStorage).toHaveLength(0);
});

it("switches, and remembers the choice whatever the system setting", () => {
  load();
  fireEvent.click(button("dark"));
  expect(isDark()).toBe(true);
  load();
  expect(isDark()).toBe(true);

  setSystem("dark");
  fireEvent.click(button("light"));
  expect(isDark()).toBe(false);
  load();
  expect(isDark()).toBe(false);
  setSystem("light");
  setSystem("dark");
  expect(isDark()).toBe(false);
});

it("still switches when the browser blocks storage", () => {
  const blocked = () => {
    throw new DOMException("Blocked", "SecurityError");
  };
  const spies = [
    spyOn(Storage.prototype, "getItem").mockImplementation(blocked),
    spyOn(Storage.prototype, "setItem").mockImplementation(blocked),
  ];
  try {
    setSystem("dark");
    load();
    expect(isDark()).toBe(true);
    fireEvent.click(button("light"));
    expect(isDark()).toBe(false);
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});
