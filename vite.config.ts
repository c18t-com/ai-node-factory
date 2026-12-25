import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

const root = import.meta.dirname

export default defineConfig({
  root: resolve(root, "web"),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(root, "web/src") } },
  // Inside the Go module, which can only embed files of its own.
  build: { outDir: resolve(root, "server/dist"), emptyOutDir: true },
  test: {
    root,
    include: ["{web,scripts}/**/*.test.{ts,tsx}"],
    reporters: ["default", ["json", { outputFile: "reports/vitest.json" }]],
  },
})
