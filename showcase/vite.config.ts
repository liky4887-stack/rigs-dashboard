import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Relative base: the build must work from any static path (Workers, Pages, previews).
  base: "./",
});
