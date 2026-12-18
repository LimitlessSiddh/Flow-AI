import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const api = `http://127.0.0.1:${process.env.API_PORT ?? 8787}`;

// The phone opens Flow through Tailscale (https://<mac>.<tailnet>.ts.net), so allow that host name.
const allowedHosts = [".ts.net"];

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, allowedHosts, proxy: { "/api": api } },
  preview: { port: 5173, allowedHosts, proxy: { "/api": api } },
});
