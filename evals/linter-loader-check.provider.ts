import { lintFiles } from "../lib/review/linter";

export default class LinterLoaderCheckProvider {
  id() {
    return "linter-loader-check";
  }

  async callApi() {
    const jsxResult = await lintFiles([
      {
        path: "src/JsxOnly.tsx",
        content: 'import A from "./A"; export const View = () => <A />;',
      },
    ]);
    const typescriptResult = await lintFiles([
      { path: "src/Typed.ts", content: "const x: any = 1;" },
    ]);
    const results = [jsxResult, typescriptResult];
    const unavailable = results.flatMap((result) =>
      result.diagnostics.filter(({ reason }) => reason === "parser-unavailable"),
    );
    if (unavailable.length) {
      throw new Error("Linter loader check failed: a parser-unavailable diagnostic was returned.");
    }
    if (results.some(({ diagnostics }) => diagnostics.length > 0)) {
      throw new Error(`Linter loader check returned diagnostics: ${JSON.stringify(results.map(({ diagnostics }) => diagnostics))}`);
    }
    if (jsxResult.findings.length > 0) {
      throw new Error(`JSX-only import produced findings: ${JSON.stringify(jsxResult.findings)}`);
    }
    if (!typescriptResult.findings.some(({ rule }) => rule === "@typescript-eslint/no-explicit-any")) {
      throw new Error("TypeScript snippet did not produce @typescript-eslint/no-explicit-any.");
    }

    return {
      output: JSON.stringify({
        jsx: { findings: jsxResult.findings, diagnostics: jsxResult.diagnostics },
        typescript: { findings: typescriptResult.findings, diagnostics: typescriptResult.diagnostics },
      }),
    };
  }
}
