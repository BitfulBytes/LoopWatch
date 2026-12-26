// Links and titles (OSC) hold text up to an end mark, colours and cursor moves (CSI) end with a letter, and
// the rest are short. In that order, because the last pattern also fits the start of the others.
const TERMINAL_CODES =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these characters are what it looks for
  /\u001b\][^\u0007\u001b\u009c]*(?:\u0007|\u001b\\|\u009c)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[0-~]/g;

/** Removes what colours and formats text in a terminal. */
export function stripTerminalCodes(text: string): string {
  return text.replace(TERMINAL_CODES, "");
}
