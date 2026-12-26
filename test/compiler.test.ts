import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

// Exercise the installed compiler launcher, not npx (which could download code).
// In maintenance/linked checkouts, node_modules itself can be a symlink.
test("local compiler resolves configuration imports and propagates type errors from paths with spaces", () => {
  const require = createRequire(import.meta.url);
  const compiler = join(dirname(require.resolve("typescript/package.json")), "bin", "tsc");
  const fixture = mkdtempSync(join(tmpdir(), "pi assistant compiler "));
  const configSource = fileURLToPath(new URL("../src/config.ts", import.meta.url));
  const input = join(fixture, "configuration fixture.ts");
  const project = join(fixture, "tsconfig.json");
  try {
    writeFileSync(join(fixture, "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(project, JSON.stringify({
      compilerOptions: {
        target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext",
        strict: true, noEmit: true, allowImportingTsExtensions: true,
        types: ["node"],
        typeRoots: [dirname(dirname(require.resolve("@types/node/package.json")))],
      },
      files: [input],
    }));
    const declaration = `import type { AssistantConfig } from ${JSON.stringify(configSource)};\n`;
    const compile = () => spawnSync(process.execPath, [compiler, "--project", project, "--pretty", "false"], {
      cwd: fixture, encoding: "utf8", timeout: 30_000,
    });
    writeFileSync(input, declaration + 'const config: AssistantConfig = { mode: "external", gatewayUrl: "https://fixture.invalid", tokenEnv: "FIXTURE_TOKEN" };\n');
    const valid = compile();
    assert.ifError(valid.error);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);

    // Negative control: the actual external-mode interface must reject a number.
    writeFileSync(input, declaration + 'const config: AssistantConfig = { mode: "external", gatewayUrl: 123, tokenEnv: "FIXTURE_TOKEN" };\n');
    const invalid = compile();
    assert.ifError(invalid.error);
    assert.equal(invalid.status, 2, invalid.stdout + invalid.stderr);
    assert.match(invalid.stdout + invalid.stderr, /TS2322.*number.*string/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
