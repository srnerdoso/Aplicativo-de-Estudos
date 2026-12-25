import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import jsxA11y from "eslint-plugin-jsx-a11y";

export default tseslint.config(
  {
    ignores: ["dist", "src-tauri", "node_modules"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
      "jsx-a11y": jsxA11y,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
    },
  },
  {
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "tauri",
              message: "Domain layer must remain pure and cannot import Tauri.",
            },
            {
              name: "react",
              message: "Domain layer must remain pure and cannot import React.",
            },
            {
              name: "react-dom",
              message:
                "Domain layer must remain pure and cannot import React DOM.",
            },
            {
              name: "zustand",
              message:
                "Domain layer must remain pure and cannot import Zustand.",
            },
            {
              name: "zod",
              message: "Domain layer must remain pure and cannot import Zod.",
            },
            {
              name: "better-sqlite3",
              message:
                "Domain layer must remain pure and cannot import SQLite libraries.",
            },
            {
              name: "fs",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
            {
              name: "path",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
            {
              name: "crypto",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
            {
              name: "os",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
            {
              name: "process",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
            {
              name: "child_process",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
            {
              name: "net",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
            {
              name: "http",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
            {
              name: "https",
              message:
                "Domain layer must remain pure and cannot import Node built-ins.",
            },
          ],
          patterns: [
            {
              group: [
                "@tauri-apps/*",
                "sqlite*",
                "rusqlite*",
                "@google/*",
                "node:*",
              ],
              message:
                "Domain layer must remain pure and cannot import frameworks, persistence, external SDKs, or Node built-ins.",
            },
          ],
        },
      ],
    },
  },
);
