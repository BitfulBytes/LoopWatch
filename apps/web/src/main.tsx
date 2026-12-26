import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { addSessions } from "./opened-sessions.ts";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// Set by `bun run dev:fixtures`. Other builds leave the invented sessions out.
const mockData = import.meta.env.MODE === "fixtures";
if (mockData) addSessions((await import("./opened-fixtures.ts")).openedFixtures);

createRoot(root).render(
  <StrictMode>
    <App mockData={mockData} />
  </StrictMode>,
);
