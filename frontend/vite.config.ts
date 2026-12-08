import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The build goes to ../web, which FastAPI serves. It is committed so the app runs
// with Python alone; run `npm run build` after changing anything in src/.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../web",
    emptyOutDir: true,
    // One JS file: the backend inlines it into the standalone report (/api/report.html).
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  server: {
    port: 5173,
    // During `npm run dev`, API calls go to the FastAPI server.
    proxy: { "/api": "http://127.0.0.1:8010", "/health": "http://127.0.0.1:8010" },
  },
});
