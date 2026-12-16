import { existsSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const requiredMedia = ["rig-assembly-audio.m4a", "rig-assembly-poster.jpg", "rig-complete.jpg", "rig-ambient.jpg", ...Array.from({length:39}, (_,i)=>`frames/${String(i).padStart(2,"0")}.webp`)];
const componentsReady = (paths: string[]) => paths.every(file => existsSync(new URL(`./public/media/${file}`, import.meta.url)));
const wide = ["wide-start.webp", "wide-complete.webp", ...Array.from({length:77}, (_,i)=>`wide/${String(i).padStart(2,"0")}.webp`)];
const opening = ["opening-audio.m4a", "opening-start.webp", "opening-wide-start.webp", ...Array.from({length:32}, (_,i)=>`opening/${String(i).padStart(2,"0")}.webp`), ...Array.from({length:64}, (_,i)=>`opening-wide/${String(i).padStart(2,"0")}.webp`)];
export default defineConfig({
  plugins: [react()],
  base: "./",
  define: {
    __SHOWCASE_HAS_FILM__: JSON.stringify(componentsReady(requiredMedia)),
    __SHOWCASE_HAS_WIDE__: JSON.stringify(componentsReady(wide)),
    __SHOWCASE_HAS_OPENING__: JSON.stringify(componentsReady(opening)),
  },
});
