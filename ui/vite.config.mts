import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";

export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "build",
  },
  server: {
    host: process.env.DOCKETEER_DEV_HOST || "127.0.0.1",
    port: 4000,
    strictPort: true,
    headers: process.env.MODE === 'browser' ? { 'Content-Security-Policy': "frame-ancestors 'none'" } : {},
    proxy: process.env.MODE === 'browser' ? {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false },
    } : {},
  },
});
