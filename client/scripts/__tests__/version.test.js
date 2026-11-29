// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildVersion } from "../version.js";

const SHA = "c".repeat(40);
const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function checkout() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gf-site-version-"));
  dirs.push(root);
  fs.mkdirSync(path.join(root, ".git", "refs", "heads"), { recursive: true });
  fs.writeFileSync(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  fs.writeFileSync(path.join(root, ".git", "refs", "heads", "main"), `${SHA}\n`);
  const client = path.join(root, "client");
  fs.mkdirSync(client);
  return client;
}

describe("website build version", () => {
  it("uses a build setting first", () => {
    expect(buildVersion({ env: { APP_VERSION: "abcdef123" }, start: checkout() })).toMatchObject({ version: "abcdef1", source: "setting" });
  });

  it("reads the commit from the checkout being built", () => {
    const v = buildVersion({ env: {}, start: checkout() });
    expect(v).toMatchObject({ version: "ccccccc", commit: SHA, branch: "main", source: "git" });
    expect(Date.parse(v.builtAt)).not.toBeNaN();
  });

  it("says dev with neither", () => {
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), "gf-site-bare-"));
    dirs.push(bare);
    expect(buildVersion({ env: {}, start: bare })).toMatchObject({ version: "dev", source: "unknown" });
  });
});
