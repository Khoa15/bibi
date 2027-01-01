import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const webPort = Number(process.env.BIBI_WEB_PORT ?? 5173);
const apiPort = Number(process.env.BIBI_API_PORT ?? 8000);

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    proxy: {
      // changeOrigin stays off: the backend checks the browser's own Host and Origin.
      "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
    },
  },
});
