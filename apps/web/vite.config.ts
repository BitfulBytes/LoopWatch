import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type ProxyOptions } from "vite";

const serverPort = process.env.LOOPWATCH_PORT ?? "4600";

/**
 * Passes a lost server connection on to the browser, so that a live stream reconnects by itself. By
 * default the proxy keeps the browser's side open, or answers with an error, and then `EventSource`
 * gives up.
 */
const passOnLostConnection: ProxyOptions["configure"] = (proxy) => {
  proxy.on("proxyRes", (fromServer, _request, toBrowser) => {
    fromServer.on("close", () => {
      if (!fromServer.complete) toBrowser.destroy();
    });
  });
  proxy.on("error", (_error, _request, toBrowser) => {
    toBrowser.destroy();
  });
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": `${import.meta.dirname}/src` } },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.LOOPWATCH_WEB_PORT ?? 5173),
    strictPort: true,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${serverPort}`,
        changeOrigin: true,
        configure: passOnLostConnection,
      },
    },
  },
});
