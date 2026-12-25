import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import babel from "@rolldown/plugin-babel"
import react, { reactCompilerPreset } from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

const root = import.meta.dirname

export default defineConfig({
  root: resolve(root, "web"),
  plugins: [
    react(),
    // By default a component that the compiler cannot read is skipped without a word.
    babel({ presets: [reactCompilerPreset({ panicThreshold: "all_errors" })] }),
    tailwindcss(),
  ],
  resolve: { alias: { "@": resolve(root, "web/src") } },
  // Inside the Go module, which can only embed files of its own.
  build: { outDir: resolve(root, "server/dist"), emptyOutDir: true },
  test: {
    root,
    include: ["{web,scripts}/**/*.test.{ts,tsx}"],
    reporters: ["default", ["json", { outputFile: "reports/vitest.json" }]],
  },
})
