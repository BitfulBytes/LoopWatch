export interface ShellCommand {
  /** The program and its arguments, without quotes and redirections. */
  words: string[];
  /** Whether the script can only succeed when this command does. */
  decidesResult: boolean;
}

/** What stands between two commands. A line break counts as `;`. */
type Operator = "&&" | "||" | "|" | ";" | "&";

interface Step {
  words: string[];
  /** Null for the first command, and at the start of a group. */
  before: Operator | null;
}

/** After these, a failing command only changes what runs next. */
const CONDITIONS = new Set(["if", "elif", "while", "until", "!"]);

/**
 * Splits a shell script into its simple commands. Text that is only data is not taken for a command: quotes,
 * comments and here-documents. It does not follow every rule of the shell, and never fails.
 */
export function parseShellCommands(script: string): ShellCommand[] {
  let position = 0;
  /** Commands in `$(…)`. What they return is lost. */
  const substituted: ShellCommand[] = [];

  return [...markDeciding(readSteps(false)), ...substituted];

  /** Reads to the end, or to the `)` that closes a substitution. */
  function readSteps(isSubstitution: boolean): Step[] {
    const found: Step[] = [];
    const hereDocuments: { end: string; isIndented: boolean }[] = [];
    let words: string[] = [];
    let word: string | null = null;
    let isTarget = false;
    let before: Operator | null = null;
    let groups = 0;

    const endWord = () => {
      if (word !== null && !isTarget) words.push(word);
      if (word !== null) isTarget = false;
      word = null;
    };
    const endCommand = (operator: Operator | null) => {
      endWord();
      if (words.length > 0) {
        found.push({ words, before });
        words = [];
        before = null;
      }
      // A line break after `&&` or `|` does not end the command.
      before ??= operator;
    };
    /** Skips a redirection, and the file or number that follows it. */
    const redirect = (length: number) => {
      // The number in `2>`.
      if (word !== null && /^\d+$/.test(word)) word = null;
      endWord();
      position += length;
      isTarget = script[position] !== "(";
    };

    while (position < script.length) {
      const char = script[position] ?? "";
      const rest = script.slice(position, position + 3);
      if (char === "\\") {
        const next = script[position + 1] ?? "";
        if (next !== "\n") word = (word ?? "") + next;
        position += 2;
      } else if (char === "'") {
        const end = script.indexOf("'", position + 1);
        const text = script.slice(position + 1, end === -1 ? undefined : end);
        word = (word ?? "") + text;
        position += text.length + 2;
      } else if (char === '"') {
        word = (word ?? "") + readDoubleQuoted();
      } else if (rest.startsWith("$(")) {
        readSubstitution();
        word = `${word ?? ""}$()`;
      } else if (char === "#" && word === null) {
        const end = script.indexOf("\n", position);
        position = end === -1 ? script.length : end;
      } else if (char === "\n") {
        endCommand(";");
        position++;
        for (const document of hereDocuments.splice(0)) skipHereDocument(document);
      } else if (/\s/.test(char)) {
        endWord();
        position++;
      } else if (rest === "<<<") {
        redirect(3);
      } else if (rest.startsWith("<<")) {
        redirect(rest === "<<-" ? 3 : 2);
        isTarget = false;
        const [text = "", quoted, bare] =
          /^[ \t]*(?:["']([^"'\n]*)["']|([^\s;|&<>()]+))/.exec(
            script.slice(position, position + 200),
          ) ?? [];
        position += text.length;
        const end = quoted ?? bare?.replaceAll("\\", "");
        if (end !== undefined) hereDocuments.push({ end, isIndented: rest === "<<-" });
      } else if (rest.startsWith("&>")) {
        redirect(rest === "&>>" ? 3 : 2);
      } else if (char === "<" || char === ">") {
        redirect(/^(?:>>|>&|<&|>\||<>)/.test(rest) ? 2 : 1);
      } else if (rest.startsWith("&&") || rest.startsWith("||")) {
        endCommand(rest.startsWith("&&") ? "&&" : "||");
        position += 2;
      } else if (char === "|") {
        endCommand("|");
        position += rest.startsWith("|&") ? 2 : 1;
      } else if (char === ";" || char === "&") {
        endCommand(char);
        position++;
      } else if (char === "(") {
        endCommand(null);
        groups++;
        position++;
      } else if (char === ")") {
        position++;
        if (groups === 0 && isSubstitution) break;
        // Without a group it ends a pattern of `case`.
        endCommand(groups === 0 ? ";" : null);
        groups = Math.max(0, groups - 1);
      } else {
        word = (word ?? "") + char;
        position++;
      }
    }
    endCommand(null);
    // An `&` at the end has no command after it to say so.
    if (before === "&") found.push({ words: [], before });
    return found;
  }

  function readDoubleQuoted(): string {
    let text = "";
    position++;
    while (position < script.length) {
      const char = script[position] ?? "";
      if (char === '"') {
        position++;
        break;
      }
      if (script.startsWith("$(", position)) {
        readSubstitution();
        text += "$()";
      } else if (char === "\\") {
        const next = script[position + 1] ?? "";
        // Other backslashes stay, for a script inside the quotes.
        if (next !== "\n") text += /["\\$`]/.test(next) ? next : char + next;
        position += 2;
      } else {
        text += char;
        position++;
      }
    }
    return text;
  }

  function readSubstitution() {
    position += 2;
    for (const { words } of readSteps(true)) {
      if (words.length > 0) substituted.push({ words, decidesResult: false });
    }
  }

  function skipHereDocument({ end, isIndented }: { end: string; isIndented: boolean }) {
    while (position < script.length) {
      const lineEnd = script.indexOf("\n", position);
      const line = script.slice(position, lineEnd === -1 ? undefined : lineEnd);
      position = lineEnd === -1 ? script.length : lineEnd + 1;
      if ((isIndented ? line.replace(/^\t+/, "") : line) === end) return;
    }
  }
}

/** Goes from the last command to the first, because what comes after a command can hide its result. */
function markDeciding(steps: readonly Step[]): ShellCommand[] {
  const pipefail = steps.findIndex(({ words }) => words[0] === "set" && words.includes("pipefail"));
  const commands: ShellCommand[] = [];
  let isHidden = false;
  let isPiped = false;
  for (const [index, { words, before }] of [...steps.entries()].reverse()) {
    const hasPipefail = pipefail !== -1 && pipefail < index;
    // After `||`, the script can also succeed because the command never ran.
    const mayNotCount = before === "||" || CONDITIONS.has(words[0] ?? "");
    const decidesResult = !isHidden && !mayNotCount && (!isPiped || hasPipefail);
    if (words.length > 0) commands.push({ words, decidesResult });
    if (before === "|") isPiped = true;
    else if (before !== null && before !== "&&") isHidden = true;
  }
  return commands.reverse();
}
