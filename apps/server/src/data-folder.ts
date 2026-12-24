import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Where LoopWatch keeps everything it stores. */
export function dataFolder(): string {
  return join(homedir(), ".loopwatch");
}

/** Creates the folder if needed. Only the user can open it, because it holds session content. */
export function createDataFolder(folder: string): void {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
}
