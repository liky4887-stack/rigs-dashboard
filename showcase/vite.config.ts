import { existsSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const requiredMedia = ["rig-assembly.mp4", "rig-assembly-audio.m4a", "rig-assembly-poster.jpg", "rig-complete.jpg", "rig-ambient.jpg"];
export default defineConfig({
  plugins: [react()],
  base: "./",
  define: {
    __SHOWCASE_HAS_FILM__: JSON.stringify(requiredMedia.every(file => existsSync(new URL(`./public/media/${file}`, import.meta.url)))),
  },
});
