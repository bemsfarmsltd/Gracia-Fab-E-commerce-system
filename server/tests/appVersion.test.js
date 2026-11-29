import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { detectVersion, findGitDir, commitFromGit } from "../utils/appVersion.js";

const A = "a".repeat(40);
const B = "b".repeat(40);
let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gf-version-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

// A fake checkout: <root>/.git with HEAD and refs, and <root>/server/utils.
function repo({ head = "ref: refs/heads/main", loose = { "refs/heads/main": A }, packed } = {}) {
  const git = path.join(root, ".git");
  fs.mkdirSync(git, { recursive: true });
  fs.writeFileSync(path.join(git, "HEAD"), `${head}\n`);
  for (const [ref, sha] of Object.entries(loose)) {
    fs.mkdirSync(path.dirname(path.join(git, ref)), { recursive: true });
    fs.writeFileSync(path.join(git, ref), `${sha}\n`);
  }
  if (packed) fs.writeFileSync(path.join(git, "packed-refs"), `# pack-refs with: peeled fully-peeled sorted\n${packed}\n`);
  const start = path.join(root, "server", "utils");
  fs.mkdirSync(start, { recursive: true });
  return start;
}

describe("deployed version", () => {
  it("prefers a setting on the host", () => {
    const start = repo();
    expect(detectVersion({ env: { APP_VERSION: "1234567890abc" }, start })).toEqual({ version: "1234567", commit: "1234567890abc", branch: null, source: "setting" });
  });

  it("reads the commit from the checkout the app runs in, looking up from its folder", () => {
    const start = repo();
    expect(findGitDir(start)).toBe(path.join(root, ".git"));
    expect(detectVersion({ env: {}, start })).toEqual({ version: "aaaaaaa", commit: A, branch: "main", source: "git" });
  });

  it("finds refs that git has packed, and a detached HEAD", () => {
    expect(detectVersion({ env: {}, start: repo({ loose: {}, packed: `${B} refs/heads/main` }) }).commit).toBe(B);
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root);
    expect(detectVersion({ env: {}, start: repo({ head: B, loose: {} }) })).toMatchObject({ commit: B, branch: null, source: "git" });
  });

  it("follows a .git file that points somewhere else", () => {
    const real = path.join(root, "elsewhere");
    fs.mkdirSync(path.join(real, "refs", "heads"), { recursive: true });
    fs.writeFileSync(path.join(real, "HEAD"), "ref: refs/heads/main\n");
    fs.writeFileSync(path.join(real, "refs", "heads", "main"), `${A}\n`);
    const app = path.join(root, "app");
    fs.mkdirSync(app);
    fs.writeFileSync(path.join(app, ".git"), `gitdir: ${real}\n`);
    expect(commitFromGit(findGitDir(app))).toEqual({ commit: A, branch: "main" });
  });

  it("falls back to version.json written at install when the host runs a copy without .git", () => {
    const start = path.join(root, "bare");
    fs.mkdirSync(start);
    const versionFile = path.join(root, "version.json");
    fs.writeFileSync(versionFile, JSON.stringify({ commit: B, branch: "main" }));
    expect(detectVersion({ env: {}, start, versionFile })).toEqual({ version: "bbbbbbb", commit: B, branch: "main", source: "file" });
    // A checkout, when there is one, wins over an older file.
    expect(detectVersion({ env: {}, start: repo(), versionFile }).commit).toBe(A);
  });

  it("says dev when there's no setting, checkout or file", () => {
    const start = path.join(root, "bare");
    fs.mkdirSync(start);
    expect(detectVersion({ env: {}, start, versionFile: path.join(root, "missing.json") })).toMatchObject({ version: "dev", source: "unknown" });
  });

  it("is on /health", async () => {
    const { default: app } = await import("../app.js");
    const res = await request(app).get("/health");
    expect(res.body).toHaveProperty("version");
    expect(["setting", "git", "file", "unknown"]).toContain(res.body.versionSource);
    expect(Date.parse(res.body.startedAt)).not.toBeNaN();
  });
});
