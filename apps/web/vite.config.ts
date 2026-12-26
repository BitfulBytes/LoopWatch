import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { contentSecurityPolicy } from "./content-security-policy.ts";

export default defineConfig({
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  resolve: { alias: { "@": `${import.meta.dirname}/src` } },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
});
