import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    // Local dev: send waitlist requests to the API. In production a Cloudflare Pages
    // Function (functions/api/public/[[path]].js) does this.
    proxy: { "/api/public": { target: "http://127.0.0.1:3001", changeOrigin: true } },
  },
});
