import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";

export default defineConfig({
  plugins: [react(), desktopStartup()],
  base: "./",
  build: {
    outDir: "build",
    license: { fileName: "THIRD-PARTY.md" },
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

function desktopStartup(): Plugin {
  return {
    name: 'docketeer-desktop-startup',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        // Vite hoists the compiled assets into the head. Let Docker Desktop's
        // file-based WebView finish loading the document before attaching them.
        const entry = html.match(/<script type="module"[^>]* src="([^"]+)"[^>]*><\/script>/);
        const stylesheet = html.match(/<link rel="stylesheet"[^>]* href="([^"]+)"[^>]*>/);
        if (!entry || !stylesheet) throw new Error('Docketeer build is missing its entry script or stylesheet');

        return html
          .replace(entry[0], '')
          .replace(stylesheet[0], '')
          .replace('<div id="root"></div>', `<div id="root"><p id="docketeer-startup" role="status">Starting Docketeer…</p></div>
    <script>
      function startDocketeer() {
        const stylesheet = document.createElement('link');
        stylesheet.rel = 'stylesheet';
        stylesheet.href = ${JSON.stringify(stylesheet[1])};
        document.head.append(stylesheet);

        const entry = document.createElement('script');
        entry.type = 'module';
        entry.src = ${JSON.stringify(entry[1])};
        entry.addEventListener('error', () => {
          const status = document.getElementById('docketeer-startup');
          if (status) status.textContent = 'Unable to load Docketeer.';
        });
        document.head.append(entry);
      }
      if (location.protocol === 'file:') window.addEventListener('load', startDocketeer, { once: true });
      else startDocketeer();
    </script>`);
      },
    },
  };
}
