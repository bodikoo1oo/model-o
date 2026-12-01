/**
 * Every binary asset a loader fetches must load on a fresh checkout with
 * no manual step: either the file itself is committed, or it is a
 * decode target of scripts/decode-mh-skin.mjs whose *.b64 sidecar (or
 * part set) is committed. The decode runs from npm pre-hooks and from the
 * Vite config (so `npx vite` works too).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const tracked = new Set(execFileSync("git", ["ls-files", "public"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean));
const decode = readFileSync(join(root, "scripts/decode-mh-skin.mjs"), "utf8");
const targets = new Map<string, string>();
for (const m of decode.matchAll(/b64Path:\s*join\(root,\s*"([^"]+)"\),\s*binPath:\s*join\(root,\s*"([^"]+)"\)/g)) targets.set(m[2]!, m[1]!);

const binUrls = new Set<string>();
for (const f of readdirSync(join(root, "src/model"))) {
  if (!f.endsWith(".ts") || f.endsWith(".test.ts")) continue;
  for (const m of readFileSync(join(root, "src/model", f), "utf8").matchAll(/_URL\s*=\s*"(\/[^"]+\.bin)"/g)) binUrls.add(m[1]!);
}

describe("binary asset sidecars", () => {
  it("finds the loader URLs, including the official hand bones", () => {
    assert.ok(binUrls.has("/bones/hand-bones.bin"));
    assert.ok(binUrls.size >= 8, `${binUrls.size} urls`);
  });
  for (const url of binUrls) {
    it(`${url} is committed or decoded from a committed sidecar`, () => {
      const rel = "public" + url;
      if (tracked.has(rel)) return;
      const b64 = targets.get(rel);
      assert.ok(b64, `${rel} is neither committed nor a decode-mh-skin.mjs target`);
      const ok = tracked.has(b64) || [...tracked].some((t) => t.startsWith(b64 + ".part"));
      assert.ok(ok, `${b64} (sidecar of ${rel}) is not committed`);
    });
  }
  it("decodes on every entry point (npm pre-hooks and the Vite config)", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
    for (const k of ["predev", "prebuild", "pretest"]) assert.match(pkg.scripts[k] ?? "", /decode-mh-skin\.mjs/, k);
    assert.match(readFileSync(join(root, "vite.config.ts"), "utf8"), /decode-mh-skin\.mjs/);
  });
});
