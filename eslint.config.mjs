import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";

const TS_FILES = ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"];

/**
 * The strictest lint this code base holds itself to: typescript-eslint's
 * strict and stylistic TYPE-CHECKED sets, plus the rules below. Every finding
 * is an error (`pnpm lint` runs with `--max-warnings=0`), and inline
 * `eslint-disable` comments are not honoured (`noInlineConfig`): a finding is
 * fixed in the code, or the rule is changed here for everyone, with a reason.
 */
const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: "error",
      reportUnusedInlineConfigs: "error",
    },
  },
  {
    files: TS_FILES,
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // A number has one obvious text form; everything else (null, undefined,
      // objects, booleans, never) must be turned into text on purpose.
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      // 0, "" and NaN are not "missing": say which test is meant.
      "@typescript-eslint/strict-boolean-expressions": [
        "error",
        { allowString: false, allowNumber: false, allowNullableObject: true },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true, requireDefaultForNonUnion: true },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-import-type-side-effects": "error",
      "@typescript-eslint/no-shadow": "error",
      "@typescript-eslint/prefer-readonly": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "all" },
      ],
      // `document.execCommand("copy")` is the only way to copy where the async
      // Clipboard API is missing or refused (insecure contexts, older Safari,
      // in-app browsers): `shareActions.ts` falls back to it, and only to it.
      "@typescript-eslint/no-deprecated": [
        "error",
        { allow: [{ from: "lib", name: "execCommand" }] },
      ],
      "@typescript-eslint/no-unnecessary-condition": [
        "error",
        { allowConstantLoopConditions: "only-allowed-literals" },
      ],
    },
  },
  {
    rules: {
      eqeqeq: ["error", "always"],
      "no-console": ["error", { allow: ["warn", "error"] }],
      "no-param-reassign": "error",
      "object-shorthand": "error",
      "prefer-template": "error",
      "no-implicit-coercion": "error",
      "no-else-return": ["error", { allowElseIf: false }],
      "no-useless-return": "error",
      "no-lonely-if": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    // A module augmentation can only add MEMBERS to React's own interface: an
    // index signature is the one way to type CSS custom properties (`--name`)
    // there, so the "prefer Record" style rule cannot apply to this file.
    files: ["src/types/react-css.d.ts"],
    rules: { "@typescript-eslint/consistent-indexed-object-style": "off" },
  },
  {
    // Command-line scripts and local test servers report on the console.
    files: ["scripts/**", "tests/upstream/server.ts"],
    rules: { "no-console": "off" },
  },
  {
    // Plain JavaScript files carry no types to check against.
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    extends: [tseslint.configs.disableTypeChecked],
  },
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
              group: ["@/components/**/use*"],
              message: "lib/report may only use pure modules.",
            },
          ],
        },
      ],
    },
  },
  prettier,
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
