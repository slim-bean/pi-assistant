import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

// The development runner must resolve from the caller and keep fresh loader
// instances independent, including stateful CommonJS dependencies. Run in a
// disposable child so loader hooks never mutate the surrounding test runner.
test("tsx ESM API resolves caller-local packages and isolates CommonJS reload state", async () => {
  const dir = await mkdtemp(join(tmpdir(), "assistant-loader-"));
  try {
    const dependency = join(dir, "node_modules", "fixture-counter");
    await mkdir(dependency, { recursive: true });
    await writeFile(join(dependency, "package.json"), JSON.stringify({ name: "fixture-counter", main: "index.cjs" }));
    await writeFile(join(dependency, "index.cjs"), "let count = 0; exports.next = () => ++count;\n");
    const caller = join(dir, "entry.cts");
    await writeFile(caller, 'const counter = require("fixture-counter"); module.exports = { next: counter.next };\n');
    const script = `
      import assert from "node:assert/strict";
      import { require as tsxRequire } from ${JSON.stringify(import.meta.resolve("tsx/cjs/api"))};
      import { tsImport } from ${JSON.stringify(import.meta.resolve("tsx/esm/api"))};
      const caller = ${JSON.stringify(caller)};
      assert.equal(tsxRequire("fixture-counter", caller).next(), 1);
      const first = (await tsImport(caller, import.meta.url)).default;
      const second = (await tsImport(caller, import.meta.url)).default;
      assert.equal(first.next(), 1);
      assert.equal(first.next(), 2);
      assert.equal(second.next(), 1);
      assert.equal(first.next(), 3);
      console.log("caller-local resolution and reload isolation passed");
    `;
    const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", script], {
      cwd: dir, timeout: 20_000, maxBuffer: 64 * 1024,
    });
    assert.match(stdout, /caller-local resolution and reload isolation passed/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
