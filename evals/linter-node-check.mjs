import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lintFiles } from "../lib/review/linter.ts";
import { EVAL_CASES } from "./linter-case-list.ts";

const unavailable = [];

for (const { id, path } of EVAL_CASES) {
  const content = readFileSync(join("evals", "cases", `${id}.txt`), "utf8");
  const result = await lintFiles([{ path, content }]);
  const report = { case: id, findings: result.findings, diagnostics: result.diagnostics };
  console.log(JSON.stringify(report));
  if (result.diagnostics.some(({ reason }) => reason === "parser-unavailable")) unavailable.push(id);
}

if (unavailable.length) {
  throw new Error(`TypeScript parser unavailable for cases: ${unavailable.join(", ")}`);
}
