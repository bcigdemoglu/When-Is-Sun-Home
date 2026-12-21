/**
 * Writes the agent report's JSON Schema where the site serves it
 * (`public/schema/report.json`, not checked in): run by `pnpm build` and
 * `pnpm dev`, so it is always made from the code being built.
 */
import fs from "node:fs";
import path from "node:path";

import { reportSchema } from "./reportSchema";

const out = path.resolve(__dirname, "../public/schema/report.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(reportSchema(), null, 1)}\n`);
console.log(`report-schema: wrote ${path.relative(process.cwd(), out)}`);
