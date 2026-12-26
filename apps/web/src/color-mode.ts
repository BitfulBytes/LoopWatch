import { useSyncExternalStore } from "react";

export type ColorMode = "light" | "dark";

/**
 * The only thing the app stores. `index.html` reads it too, and sets the mode before the first paint. The
 * name says whose it is, because all sites of one GitHub Pages account share their storage.
 */
const STORAGE_KEY = "loopwatch-color-mode";

const listeners = new Set<() => void>();

/** The class on the root element is the mode, so that the styles and the button cannot disagree. */
const currentMode = (): ColorMode =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

export function useColorMode(): ColorMode {
  return useSyncExternalStore(subscribe, currentMode);
}

/** Switches the mode and remembers it. From then on the system setting is not followed. */
export function chooseColorMode(mode: ColorMode) {
  show(mode);
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // The browser blocks storage, so the choice lasts until a refresh.
  }
}

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", ({ matches }) => {
  if (!hasChosen()) show(matches ? "dark" : "light");
});

function hasChosen(): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "light" || stored === "dark";
  } catch {
    return false;
  }
}

function show(mode: ColorMode) {
  document.documentElement.classList.toggle("dark", mode === "dark");
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
