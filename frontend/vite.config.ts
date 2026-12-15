import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
    {
      // The production CSP in index.html would block Vite's HMR client
      // in dev; strip it only when serving, keep it in builds.
      name: "strip-csp-in-dev",
      apply: "serve",
      transformIndexHtml(html: string) {
        return html.replace(/<meta[^>]*Content-Security-Policy[^>]*>/, "");
      },
    },
  ],
  base: "./",
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8765",
        changeOrigin: true,
        ws: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:8765",
        ws: true,
      },
    },
  },
});
