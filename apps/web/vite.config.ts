import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The Stellar libraries expect Node's Buffer. See src/session/buffer.ts.
  define: { global: "globalThis" },
  resolve: { alias: { buffer: "buffer/" } },
  build: { target: "es2023", chunkSizeWarningLimit: 1_500 },
});
