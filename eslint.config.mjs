import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    // Playwright fixtures receive a callback named `use`, which the React
    // hooks rule mistakes for React's `use()`. There is no React in here.
    files: ["tests/**"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  {
    // The report core runs on the server too (the agent-facing report): no
    // React, no browser-only module, no app state store. Only the pure parts
    // of `@/state` (the URL codec and the settings schema).
    files: ["src/lib/report/**"],
    ignores: ["src/lib/report/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "react", message: "lib/report is server-safe: no React." },
            {
              name: "@/state",
              message:
                "Import @/state/urlCodec or @/state/schema (the barrel pulls in client modules).",
            },
          ],
          patterns: [
            { group: ["@tanstack/*"], message: "lib/report is server-safe: no TanStack Query." },
            {
              group: ["@/hooks/*", "@/state/store", "@/state/urlSync"],
              message: "lib/report is server-safe: no hooks or stores.",
            },
            {
              group: ["@/components/**/*.tsx", "@/components/**/use*"],
              message: "lib/report may only use pure modules.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    "tests/e2e/_scratch/**",
    ".hook-build/**",
  ]),
]);

export default eslintConfig;
