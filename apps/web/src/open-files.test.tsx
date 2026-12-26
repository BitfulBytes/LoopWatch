import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { exampleTranscript } from "@loopwatch/fixtures/example-transcript";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "./App.tsx";
import { clearFiles, openFiles } from "./opened-files.ts";
import { openedFixtures } from "./opened-fixtures.ts";
import { openSessions } from "./opened-sessions.ts";

const transcript = (id: string, question: string, name = `${id}.jsonl`) => {
  const more = { sessionId: id, cwd: "/work/demo", isSidechain: false };
  const lines = [
    {
      type: "user",
      uuid: `${id}-1`,
      parentUuid: null,
      timestamp: "2026-01-02T03:04:05.000Z",
      message: { role: "user", content: question },
      ...more,
    },
    {
      type: "assistant",
      uuid: `${id}-2`,
      parentUuid: `${id}-1`,
      timestamp: "2026-01-02T03:04:09.000Z",
      message: {
        id: `${id}-message`,
        role: "assistant",
        model: "claude-opus-5-6",
        content: [{ type: "text", text: "Done." }],
      },
      ...more,
    },
  ];
  return new File([lines.map((line) => `${JSON.stringify(line)}\n`).join("")], name);
};
const [exampleSession, ...exampleSubagents] = exampleTranscript
  .filter(({ path }) => path.endsWith(".jsonl"))
  .toSorted((a, b) => a.path.length - b.path.length)
  .map(({ path, text }) => new File([text], path.split("/").at(-1) ?? "")) as [File, ...File[]];
const LANDING_TITLE = /^See what Claude/;
const EXAMPLE_TITLE = /Late evening orders/;

function open(path = "/") {
  window.history.replaceState(null, "", path);
  render(<App />);
}

/** Waits until the files before it are done, by queueing none. */
const settle = () => act(async () => void (await openFiles([])));
/** Without waiting until they are open. */
const startDrop = (...files: File[]) =>
  fireEvent.drop(screen.getByRole("main"), { dataTransfer: { files, types: ["Files"] } });
async function drop(...files: File[]) {
  startDrop(...files);
  await settle();
}
async function choose(button: string, ...files: File[]) {
  const input = screen.getByRole("button", { name: button }).nextElementSibling as HTMLInputElement;
  const clicked = spyOn(input, "click").mockImplementation(() => {});
  fireEvent.click(screen.getByRole("button", { name: button }));
  expect(clicked).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { files } });
  await settle();
}

const heading = (name: string | RegExp) => screen.getByRole("heading", { level: 1, name });
const titles = () =>
  within(screen.getByRole("table"))
    .getAllByRole("link")
    .map((link) => link.textContent)
    .sort();

afterEach(() => {
  cleanup();
  act(clearFiles);
});

describe("one session", () => {
  it("opens directly when its file is dropped", async () => {
    open();
    await drop(transcript("a", "Ask A"));
    expect(heading("Ask A")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens directly when its file is chosen", async () => {
    open();
    await choose("Choose files", transcript("a", "Ask A"));
    expect(heading("Ask A")).toBeDefined();
  });

  it("opens again at its address after a refresh, with the event that was open", async () => {
    open("/sessions/a#some-event");
    await choose("Choose files", transcript("a", "Ask A"));
    expect(heading("Ask A")).toBeDefined();
    expect(window.location.hash).toBe("#some-event");
  });
});

describe("several sessions", () => {
  it("open the list", async () => {
    open();
    await drop(transcript("a", "Ask A"), transcript("b", "Ask B"));
    expect(heading("Sessions")).toBeDefined();
    expect(titles()).toEqual(["Ask A", "Ask B"]);
  });

  it("can be added to, and cleared", async () => {
    open();
    await drop(transcript("a", "Ask A"), transcript("b", "Ask B"));
    await choose("Add files", transcript("c", "Ask C"));
    expect(titles()).toEqual(["Ask A", "Ask B", "Ask C"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(heading(LANDING_TITLE)).toBeDefined();
    // Nothing of them is left to come back.
    await drop(transcript("d", "Ask D"));
    expect(heading("Ask D")).toBeDefined();
  });

  it("are all there when files are dropped while others are being read", async () => {
    open();
    startDrop(transcript("a", "Ask A"));
    await drop(transcript("b", "Ask B"));
    expect(titles()).toEqual(["Ask A", "Ask B"]);
  });

  it("do not come back when cleared while they are being read", async () => {
    open();
    startDrop(transcript("a", "Ask A"));
    act(clearFiles);
    await settle();
    expect(heading(LANDING_TITLE)).toBeDefined();
  });
});

describe("after the example", () => {
  it("one session opens in its place", async () => {
    open("/example");
    expect(heading(EXAMPLE_TITLE)).toBeDefined();
    await choose("Open your files", transcript("a", "Ask A"));
    expect(heading("Ask A")).toBeDefined();
    expect(screen.queryByText("Example")).toBeNull();
  });

  it("several open the list, without the example", async () => {
    open("/example");
    await drop(transcript("a", "Ask A"), transcript("b", "Ask B"));
    expect(titles()).toEqual(["Ask A", "Ask B"]);
  });
});

describe("a file with a problem", () => {
  const notes = () => new File(["# Notes\n"], "notes.jsonl");
  const damaged = () => new File([transcript("a", "Ask A"), '{"type":"assis'], "cut.jsonl");

  it("is named with the reason, and the others still open", async () => {
    open();
    await drop(notes(), transcript("a", "Ask A"));
    expect(heading("Ask A")).toBeDefined();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("1 file could not be opened");
    expect(alert.textContent).toContain("notes.jsonl: This file has no messages");
    fireEvent.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("changes nothing on its own, such as a folder", async () => {
    open();
    await drop(transcript("a", "Ask A"), transcript("b", "Ask B"));
    const folder = new File([], "project");
    folder.arrayBuffer = () => Promise.reject(new Error("Not a file"));
    await drop(folder);
    expect(titles()).toEqual(["Ask A", "Ask B"]);
    expect(screen.getByRole("alert").textContent).toContain("project: The browser could not read");
  });

  it("is said to be shown in part when it is damaged, but not again for later files", async () => {
    open();
    await drop(damaged());
    expect(heading("Ask A")).toBeDefined();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("There is a problem with 1 file");
    expect(alert.textContent).toContain("cut.jsonl: 1 line of this file could not be read");
    await drop(transcript("b", "Ask B"));
    expect(titles()).toEqual(["Ask A", "Ask B"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a session with subagents", () => {
  it("says that their work is missing, until their files are added there", async () => {
    // Cancelling an animation, as happens when many rows are added, is an error in happy-dom only.
    const media = spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    open();
    await drop(exampleSession);
    expect(heading(EXAMPLE_TITLE)).toBeDefined();
    expect(screen.getByText("Some subagent work is missing")).toBeDefined();
    await choose("Add files", ...exampleSubagents);
    expect(heading(EXAMPLE_TITLE)).toBeDefined();
    expect(screen.queryByText("Some subagent work is missing")).toBeNull();
    media.mockRestore();
  });

  it("says when only the subagents are there", async () => {
    open();
    await drop(...exampleSubagents);
    expect(screen.getByText("Only the work of subagents is shown")).toBeDefined();
  });
});

describe("while files are dragged or read", () => {
  const status = () => screen.getByRole("status", { name: "Opening files" }).textContent;

  it("says so while files are above the page, but not for text", () => {
    open();
    const main = screen.getByRole("main");
    // happy-dom has no `DragEvent`, and Testing Library then leaves out where the pointer goes.
    const leaveTo = (relatedTarget: Element | null) =>
      fireEvent(main, new MouseEvent("dragleave", { bubbles: true, relatedTarget }));
    fireEvent.dragOver(main, { dataTransfer: { types: ["text/plain"] } });
    expect(status()).toBe("");
    // Only when it is cancelled does the browser let the page have the files.
    expect(fireEvent.dragOver(main, { dataTransfer: { types: ["Files"] } })).toBe(false);
    expect(status()).toContain("Drop to open");
    leaveTo(document.body);
    expect(status()).toContain("Drop to open");
    leaveTo(null);
    expect(status()).toBe("");
  });

  it("says that files are being read when it takes longer than a moment", async () => {
    open();
    const slow = transcript("a", "Ask A");
    const bytes = await slow.arrayBuffer();
    const reading = Promise.withResolvers<ArrayBuffer>();
    slow.arrayBuffer = () => reading.promise;
    startDrop(slow);
    expect(status()).toBe("");
    expect(await screen.findByText("Reading 1 file…")).toBeDefined();
    reading.resolve(bytes);
    await settle();
    expect(status()).toBe("");
    expect(heading("Ask A")).toBeDefined();
  });
});

it("replaces invented sessions, and then no longer says that the data is invented", async () => {
  act(() => openSessions(openedFixtures));
  window.history.replaceState(null, "", "/");
  render(<App mockData />);
  expect(screen.getByText("Mock data")).toBeDefined();
  await drop(transcript("a", "Ask A"));
  expect(heading("Ask A")).toBeDefined();
  expect(screen.queryByText("Mock data")).toBeNull();
});
