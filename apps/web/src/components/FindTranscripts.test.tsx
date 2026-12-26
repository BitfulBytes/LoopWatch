import { afterEach, expect, it, spyOn } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { guessOperatingSystem } from "@/lib/operating-system.ts";
import { FindTranscripts } from "./FindTranscripts.tsx";

afterEach(cleanup);

const choose = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("gives the command for the chosen system, and keeps one chosen", () => {
  render(<FindTranscripts />);
  choose("Windows");
  expect(screen.getByText('explorer "$HOME\\.claude\\projects"')).toBeDefined();
  choose("Windows");
  expect(screen.getByRole("button", { name: "Windows", pressed: true })).toBeDefined();
  choose("macOS");
  expect(screen.getByText("open ~/.claude/projects")).toBeDefined();
});

it("copies the command, and says whether that worked", async () => {
  const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  render(<FindTranscripts />);
  choose("Linux");
  choose("Copy");
  expect(await screen.findByRole("button", { name: "Copied" })).toBeDefined();
  expect(write).toHaveBeenCalledWith("xdg-open ~/.claude/projects");

  choose("macOS");
  write.mockRejectedValue(new Error("Not allowed"));
  choose("Copy");
  expect(await screen.findByRole("button", { name: "Could not copy" })).toBeDefined();
  write.mockRestore();
});

it.each([
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", "macOS"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", "Windows"],
  ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101", "Linux"],
] as const)("guesses the system from %j", (userAgent, system) => {
  expect(guessOperatingSystem(userAgent)).toBe(system);
});
