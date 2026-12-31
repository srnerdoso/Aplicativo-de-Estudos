import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          clearMocks: true,
          include: ["src/**/*.spec.ts"],
        },
      },
      {
        test: {
          name: "dom",
          environment: "jsdom",
          clearMocks: true,
          include: ["src/**/*.spec.tsx"],
          setupFiles: ["src/presentation/__tests__/setup-dom.ts"],
        },
      },
    ],
  },
});
