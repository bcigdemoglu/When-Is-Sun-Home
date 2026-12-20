/**
 * The server's report must never reach a "use client" module: on the server,
 * such a module's exports are references for the browser, not functions,
 * and a call to one fails only at run time. Walks every runtime import
 * (type-only imports are erased) from the report's entry points.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");
const ENTRIES = ["lib/report/http.ts", "lib/report/page.ts", "app/llms.txt/route.ts"];

function resolveImport(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(from), specifier);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function runtimeImports(file: string): string[] {
  const source = fs.readFileSync(file, "utf8");
  const found: string[] = [];
  const pattern = /(?:^|\n)\s*(import|export)\s+(type\s+)?([^;]*?)\s+from\s+["']([^"']+)["']/g;
  for (const [, , typeOnly, clause, specifier] of source.matchAll(pattern)) {
    if (typeOnly !== undefined) continue;
    // Both groups are required by the pattern; the check only tells TypeScript so.
    if (clause === undefined || specifier === undefined) continue;
    // `import { type A, type B }` only: erased as well.
    const names = clause.replace(/[{}\s]/g, "");
    if (
      clause.includes("{") &&
      names
        .split(",")
        .filter(Boolean)
        .every((name) => name.startsWith("type"))
    )
      continue;
    found.push(specifier);
  }
  for (const [, specifier] of source.matchAll(/(?:^|\n)\s*import\s+["']([^"']+)["']/g)) {
    if (specifier !== undefined) found.push(specifier);
  }
  return found;
}

describe("the server report's imports", () => {
  it("never reach a client module", () => {
    const seen = new Set<string>();
    const queue = ENTRIES.map((entry) => path.join(SRC, entry));
    const client: string[] = [];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (seen.has(file)) continue;
      seen.add(file);
      if (/^\s*["']use client["']/.test(fs.readFileSync(file, "utf8")))
        client.push(path.relative(SRC, file));
      for (const specifier of runtimeImports(file)) {
        const target = resolveImport(file, specifier);
        if (target !== null) queue.push(target);
      }
    }
    expect(seen.size).toBeGreaterThan(20);
    expect(client).toEqual([]);
  });
});
