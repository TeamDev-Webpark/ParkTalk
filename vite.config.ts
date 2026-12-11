import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import basicSsl from "@vitejs/plugin-basic-ssl";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
    proxy: {
      "/api": {
        target: process.env.DEVHUB_API_PROXY_TARGET || process.env.PARKTALK_API_PROXY_TARGET || "http://127.0.0.1:5000",
        changeOrigin: true,
      },
    },
  },
  // Demo: `npm run demo` serves the production build here, `npm run demo:tunnel`
  // exposes it over HTTPS via Cloudflare. /api is proxied like the dev server.
  preview: {
    port: 4173,
    strictPort: true,
    allowedHosts: [".trycloudflare.com"],
  },
  plugins: [
    react(),
    mode === "development" && basicSsl(),
    mode === "development" && componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));
