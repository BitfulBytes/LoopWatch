import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** Where LoopWatch keeps everything it stores. `LOOPWATCH_DATA_DIR` moves it. */
export function dataFolder(env: Record<string, string | undefined> = process.env): string {
  return resolve(env.LOOPWATCH_DATA_DIR || join(homedir(), ".loopwatch"));
}

/** Creates the folder if needed. Only the user can open it, because it holds session content. */
export function createDataFolder(folder: string): void {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
}
