export type OperatingSystem = "macOS" | "Windows" | "Linux";

/** A guess from what the browser says about itself. */
export function guessOperatingSystem(userAgent = navigator.userAgent): OperatingSystem {
  if (/Windows/.test(userAgent)) return "Windows";
  if (/Linux|X11|CrOS/.test(userAgent)) return "Linux";
  return "macOS";
}
