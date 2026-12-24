import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base so the same build works on GitHub Pages, Vercel or a subfolder.
export default defineConfig({ base: "./", plugins: [react()], build: { chunkSizeWarningLimit: 700 } });
