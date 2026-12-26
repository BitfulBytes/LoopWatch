import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Router } from "wouter";
import { App } from "./App.tsx";
import { openSessions } from "./opened-sessions.ts";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// "/" locally and "/LoopWatch/" on GitHub Pages. The router wants it without the last slash.
const base = import.meta.env.BASE_URL.replace(/\/$/, "");

// Set by `bun run dev:fixtures`. Other builds leave the invented sessions out.
const mockData = import.meta.env.MODE === "fixtures";
if (mockData) openSessions((await import("./opened-fixtures.ts")).openedFixtures);

createRoot(root).render(
  <StrictMode>
    <Router base={base}>
      <App mockData={mockData} />
    </Router>
  </StrictMode>,
);
