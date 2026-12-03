import ts from "typescript";
import path from "node:path";

const configPath = ts.findConfigFile(process.cwd(), ts.sys.fileExists, "tsconfig.json");
if (!configPath) throw new Error("tsconfig.json ausente");
const config = ts.readConfigFile(configPath, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(
  { ...config.config, exclude: ["node_modules", "build", "dist"] },
  ts.sys, path.dirname(configPath),
);
const program = ts.createProgram(parsed.fileNames, { ...parsed.options, incremental: false });
const diagnostics = ts.getPreEmitDiagnostics(program);
console.log(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
  getCurrentDirectory: ts.sys.getCurrentDirectory,
  getCanonicalFileName: name => name,
  getNewLine: () => "\n",
}));
console.log(`${diagnostics.length} diagnósticos TypeScript, incluindo testes.`);
process.exitCode = diagnostics.length ? 1 : 0;
