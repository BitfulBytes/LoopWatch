// Checks how well LoopWatch understands the transcripts in a folder, without printing what was said.
import { basename, relative, resolve } from "node:path";
import { type CheckReport, createTranscriptChecker, type Finding } from "./check-transcripts.ts";
import { isTranscript, transcriptRoot } from "./find-transcripts.ts";
import { identifyTranscript, type StoredLine } from "./mapping/record.ts";
import type { Shape } from "./mapping/shapes.ts";
import { readLaunchingCall } from "./read-launching-call.ts";

const folder = process.argv[2];
const root = folder ? resolve(folder) : transcriptRoot();

// Everything named .jsonl, so that transcripts in a place LoopWatch does not look are found too.
const found = await Array.fromAsync(
  new Bun.Glob("**/*.jsonl").scan({ cwd: root, absolute: true, dot: true }),
);
// Workflows keep a list of their agents beside the transcripts.
const files = found.filter((file) => basename(file) !== "journal.jsonl");
const checker = createTranscriptChecker();
const sessions = Map.groupBy(files.sort(), (file) => identifyTranscript(file).sessionId);
for (const group of sessions.values()) {
  checker.addSession(
    await Promise.all(
      group.map(async (file) => ({
        file,
        lines: await readStoredLines(file),
        launchedByCallId: await readLaunchingCall(file),
      })),
    ),
  );
}
print(checker.report());
if (!folder) {
  const skipped = files.filter((file) => !isTranscript(root, file));
  const names = new Set(
    skipped.map((file) => relative(root, file).split("/").slice(2, -1).join("/")),
  );
  console.log(`\nFiles that LoopWatch does not follow: ${skipped.length}`);
  for (const name of names) console.log(`  in ${hideIds(name) || basename(root)}`);
}

async function readStoredLines(file: string): Promise<StoredLine[]> {
  const receivedAt = new Date().toISOString();
  const texts = (await Bun.file(file).text()).split("\n");
  if (texts.at(-1) === "") texts.pop();
  let offset = 0;
  return texts.map((text) => {
    const line = { file, offset, text, receivedAt };
    offset += Buffer.byteLength(text) + 1;
    return line;
  });
}

function print(report: CheckReport) {
  const { sessions, transcripts, lines, events, versions } = report;
  console.log(`${sessions} sessions, ${transcripts} transcripts, ${lines} lines, ${events} events`);
  console.log(`Claude Code versions: ${range(versions)}`);
  console.log(`The last new shape was in session ${report.lastNewShapeIn} of ${sessions}`);

  const byCount = (a: Finding, b: Finding) => b.count - a.count;
  const shapes = report.shapes.toSorted(byCount);
  section(
    "Unknown shapes",
    shapes.filter(({ known }) => !known),
    nameOf,
  );
  section("Problems", report.problems.toSorted(byCount), ({ problem }) => problem);
  section(
    "Known shapes",
    shapes.filter(({ known }) => known),
    nameOf,
  );
}

function section<F extends Finding>(title: string, findings: F[], name: (finding: F) => string) {
  console.log(`\n${title}: ${findings.length}`);
  for (const finding of findings) {
    const { count, sessions, versions, example } = finding;
    console.log(
      `  ${name(finding).padEnd(48)} ${count} in ${sessions} sessions, ${range(versions)}, ${example}`,
    );
  }
}

function nameOf({ kind, value }: Shape): string {
  if (value === null) return `${kind}: (none)`;
  // Names of MCP servers can say who somebody works for.
  if (kind === "tool" && value.startsWith("mcp__")) return "tool: (MCP)";
  return `${kind}: ${/^[\w./-]{1,60}$/.test(value) ? value : "(hidden)"}`;
}

function range(versions: string[]): string {
  if (versions.length === 0) return "no version";
  const [first, last] = [versions[0], versions.at(-1)];
  return first === last ? `${first}` : `${first} to ${last} (${versions.length})`;
}

function hideIds(path: string): string {
  return path.replace(/[0-9a-f-]{8,}/g, "<id>");
}
