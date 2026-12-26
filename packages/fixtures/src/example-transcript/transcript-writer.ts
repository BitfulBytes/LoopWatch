// Writes invented transcripts, with lines shaped like those of Claude Code 2.1.357. Only the fields that
// LoopWatch uses are certain to be right. Never copy lines from a real session.

type Json = string | number | boolean | null | undefined | Json[] | { [name: string]: Json };
type JsonObject = { [name: string]: Json };

export interface TranscriptSettings {
  sessionId: string;
  /** The folder the session runs in. */
  cwd: string;
  branch: string;
  startedAt: string;
  model: string;
  /** What is in the repository at the start, by path. */
  files: Readonly<Record<string, string>>;
}

/** A file in Claude Code's folder for transcripts, `~/.claude/projects`. */
export interface TranscriptFile {
  /** Relative to that folder. */
  path: string;
  text: string;
}

export interface Call {
  id: string;
  name: string;
  input: JsonObject;
  /** The user was asked about this call, and allowed it. */
  approved: boolean;
}

type Writer = ReturnType<typeof createWriter>;

/** Lines that Claude Code shows around a change. */
const CONTEXT_LINES = 3;
/** Instructions and tools, which every agent starts with. */
const FIRST_TOKENS = 16_000;
const CHARACTERS_PER_TOKEN = 4;
/** How long it takes to read, search or edit a file. */
const FILE_CALL_MS = 100;

/**
 * Starts a session with one agent, which can launch others. All of them share a clock that only moves
 * with `wait` and with work on files, and one set of files. What reading, searching and editing give follows from those files.
 */
export function createTranscript(settings: TranscriptSettings) {
  const { sessionId, cwd } = settings;
  const session = {
    ...settings,
    now: Date.parse(settings.startedAt),
    contents: new Map(Object.entries(settings.files)),
    /** Numbers the IDs, so that each is used once and stays the same. */
    lastId: 0,
  };
  const folder = `${cwd.replaceAll("/", "-")}/`;
  const main = createWriter(session, null);
  const subagents: { writer: Writer; id: string; meta: JsonObject }[] = [];

  return {
    main,

    wait(seconds: number) {
      session.now += seconds * 1000;
    },

    /** For the records that follow, after a command switched to it. */
    switchBranch(branch: string) {
      session.branch = branch;
    },

    /** Starts the subagent that an `Agent` call of the main agent asked for. */
    launch(call: Call): Writer {
      const id = `a${String(subagents.length + 1).padStart(16, "0")}`;
      const { description, subagent_type: agentType, prompt } = call.input;
      const meta = { agentType, description, toolUseId: call.id };
      const writer = createWriter(session, id);
      writer.prompt(String(prompt));
      subagents.push({ writer, id, meta });
      return writer;
    },

    /** Every file that Claude Code would have written. */
    transcripts(): TranscriptFile[] {
      return [
        { path: `${folder}${sessionId}.jsonl`, text: main.text() },
        ...subagents.flatMap(({ writer, id, meta }) => {
          const path = `${folder}${sessionId}/subagents/agent-${id}`;
          return [
            { path: `${path}.jsonl`, text: writer.text() },
            { path: `${path}.meta.json`, text: JSON.stringify(meta) },
          ];
        }),
      ];
    },
  };
}

interface Session extends TranscriptSettings {
  now: number;
  contents: Map<string, string>;
  lastId: number;
}

/** Writes the transcript of one agent. */
function createWriter(session: Session, subagentId: string | null) {
  const { cwd, sessionId } = session;
  const records: JsonObject[] = [];
  let parentUuid: string | null = null;
  /** Each block of a response has its own record. Those share the ID and the usage. */
  let response: { id: string; usage: Record<string, number> } | null = null;
  let cachedTokens = 0;
  let newTokens = FIRST_TOKENS;

  function nextId(): string {
    session.lastId += 1;
    return String(session.lastId).padStart(12, "0");
  }

  function write(type: string, fields: JsonObject) {
    const uuid = `00000000-0000-4000-8000-${nextId()}`;
    records.push({
      parentUuid,
      isSidechain: subagentId !== null,
      ...(subagentId === null ? {} : { agentId: subagentId }),
      userType: "external",
      cwd,
      sessionId,
      version: "2.1.357",
      gitBranch: session.branch,
      type,
      ...fields,
      uuid,
      timestamp: new Date(session.now).toISOString(),
    });
    parentUuid = uuid;
  }

  /** A record with the `user` role: a prompt or a result. The agent's next block is a new response. */
  function writeUser(content: Json, fields: JsonObject) {
    response = null;
    newTokens += countTokens(content);
    write("user", { message: { role: "user", content }, ...fields });
  }

  function writeReply(block: JsonObject) {
    if (response === null) {
      const usage = {
        input_tokens: 4,
        cache_creation_input_tokens: newTokens,
        cache_read_input_tokens: cachedTokens,
        output_tokens: 0,
      };
      response = { id: `msg_example_${nextId()}`, usage };
      cachedTokens += newTokens;
      newTokens = 0;
    }
    const tokens = countTokens(block);
    // Also changes the earlier records of this response, which are only written out at the end.
    response.usage.output_tokens = (response.usage.output_tokens ?? 0) + tokens;
    newTokens += tokens;
    const { id, usage } = response;
    const message = { id, type: "message", role: "assistant", model: session.model };
    write("assistant", { message: { ...message, content: [block], usage } });
  }

  function call(name: string, input: JsonObject): Call {
    const id = `toolu_example_${nextId()}`;
    writeReply({ type: "tool_use", id, name, input });
    return { id, name, input, approved: false };
  }

  /** Claude Code only writes `details` for the main agent. */
  function finish({ id, approved }: Call, content: Json, details?: Json, isError = false) {
    const error = isError ? { is_error: true } : {};
    writeUser([{ type: "tool_result", tool_use_id: id, content, ...error }], {
      ...(subagentId === null ? { toolUseResult: details } : {}),
      ...(approved ? { permissionDecision: { decision: "accept", source: "user_temporary" } } : {}),
    });
  }

  function contentOf(path: string): string {
    const content = session.contents.get(path);
    if (content === undefined) throw new Error(`There is no file ${path}`);
    return content;
  }

  return {
    call,
    finish,

    /** What the user typed or, for a subagent, what it was asked to do. */
    prompt(text: string) {
      if (subagentId !== null) return writeUser(text, {});
      const promptId = `prompt-${nextId()}`;
      writeUser(text, { origin: { kind: "human" }, promptId, turnPromptId: promptId });
    },

    say(text: string) {
      writeReply({ type: "text", text });
    },

    startCommand(command: string, description: string): Call {
      return call("Bash", { command, description });
    },

    /** The user allows a call that was waiting for it, which then starts. */
    approve(waiting: Call) {
      waiting.approved = true;
      const { id: toolUseId, name, input } = waiting;
      const timestamp = new Date(session.now).toISOString();
      records.push({ type: "call-started", toolUseId, name, input, timestamp, sessionId });
    },

    finishCommand(running: Call, stdout: string) {
      finish(running, stdout, { stdout, stderr: "", interrupted: false, isImage: false });
    },

    failCommand(running: Call, exitCode: number, output: string) {
      const content = `Exit code ${exitCode}\n${output}`;
      finish(running, content, `Error: ${content}`, true);
    },

    /** Reads whole files, all in one response. */
    read(...paths: string[]) {
      const calls = paths.map((path) => call("Read", { file_path: `${cwd}/${path}` }));
      session.now += FILE_CALL_MS;
      for (const [index, path] of paths.entries()) {
        const content = contentOf(path);
        const lines = splitLines(content);
        const text = lines.map((line, at) => `${at + 1}\t${line}`).join("\n");
        const { length } = lines;
        const file = { filePath: `${cwd}/${path}`, content, numLines: length, startLine: 1 };
        const details = { type: "text", file: { ...file, totalLines: length } };
        finish(calls[index] as Call, text, details);
      }
    },

    /** Searches the files for a regular expression. */
    grep(pattern: string, folder: string) {
      const input = { pattern, path: `${cwd}/${folder}`, output_mode: "content", "-n": true };
      const started = call("Grep", input);
      session.now += FILE_CALL_MS;
      const expression = new RegExp(pattern);
      const found = [...session.contents]
        .filter(([path]) => path.startsWith(`${folder}/`))
        .flatMap(([path, content]) =>
          splitLines(content).flatMap((line, at) =>
            expression.test(line) ? [`${path}:${at + 1}:${line}`] : [],
          ),
        );
      const content = found.join("\n");
      const details = { mode: "content", content, numLines: found.length };
      finish(started, content || "No matches found", details);
    },

    /** Replaces text that is in the file exactly once. */
    edit(path: string, oldText: string, newText: string) {
      const before = contentOf(path);
      if (before.split(oldText).length !== 2) throw new Error(`Not once in ${path}: ${oldText}`);
      const after = before.replace(oldText, () => newText);
      const filePath = `${cwd}/${path}`;
      const input = { file_path: filePath, old_string: oldText, new_string: newText };
      const started = call("Edit", input);
      session.now += FILE_CALL_MS;
      session.contents.set(path, after);
      finish(started, `The file ${filePath} has been updated successfully.`, {
        filePath,
        oldString: oldText,
        newString: newText,
        structuredPatch: [changedLines(splitLines(before), splitLines(after))],
      });
    },

    text(): string {
      return records.map((record) => `${JSON.stringify(record)}\n`).join("");
    },
  };
}

/** The one part that differs, as a hunk of a diff. */
function changedLines(before: string[], after: string[]) {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < shortest - start && before.at(-1 - end) === after.at(-1 - end)) end += 1;

  const from = Math.max(0, start - CONTEXT_LINES);
  const oldEnd = before.length - end;
  const newEnd = after.length - end;
  const lines = [
    ...before.slice(from, start).map((line) => ` ${line}`),
    ...before.slice(start, oldEnd).map((line) => `-${line}`),
    ...after.slice(start, newEnd).map((line) => `+${line}`),
    ...before.slice(oldEnd, oldEnd + CONTEXT_LINES).map((line) => ` ${line}`),
  ];
  const oldLines = lines.filter((line) => !line.startsWith("+")).length;
  const newLines = lines.filter((line) => !line.startsWith("-")).length;
  return { oldStart: from + 1, oldLines, newStart: from + 1, newLines, lines };
}

/** Without an empty line after the last newline. */
function splitLines(text: string): string[] {
  return text.replace(/\n$/, "").split("\n");
}

function countTokens(content: Json): number {
  return Math.ceil(JSON.stringify(content ?? null).length / CHARACTERS_PER_TOKEN);
}
