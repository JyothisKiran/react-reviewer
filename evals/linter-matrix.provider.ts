import { runAllCases } from "./linter-validation";

export default class LinterMatrixProvider {
  id() {
    return "linter-matrix-fake-model";
  }

  async callApi() {
    return { output: JSON.stringify(await runAllCases()) };
  }
}
