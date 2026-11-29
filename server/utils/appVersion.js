import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Which commit is running, for /health, so a deploy can be confirmed.
// In order:
//   1. a setting on the host: APP_VERSION (or a platform's own commit variable)
//   2. the git checkout the app was deployed from, read straight from the
//      .git folder (no git program needed), looking up from this folder
//   3. server/version.json, written by "npm install" (scripts/writeVersion.js)
//      for hosts that run the app from a copy without .git
//   4. "dev"
// The website does the same at build time (client/scripts/version.js).

const ENV_KEYS = ["APP_VERSION", "RENDER_GIT_COMMIT", "SOURCE_COMMIT", "GIT_COMMIT", "COMMIT_SHA", "SOURCE_VERSION"];
const SHA = /^[0-9a-f]{40}$/i;

const read = (file) => {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
};

// The .git directory at or above `start`. A worktree or submodule has a
// ".git" file pointing at the real one ("gitdir: ...").
export function findGitDir(start, levels = 5) {
  let dir = start;
  for (let i = 0; i <= levels; i += 1) {
    const candidate = path.join(dir, ".git");
    try {
      const stat = fs.statSync(candidate);
      if (stat.isDirectory()) return candidate;
      const pointer = read(candidate)?.match(/^gitdir:\s*(.+)$/m)?.[1];
      if (pointer) return path.resolve(dir, pointer);
    } catch {
      // not here; look one level up
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

// The commit HEAD points at, or null.
export function commitFromGit(gitDir) {
  if (!gitDir) return null;
  const head = read(path.join(gitDir, "HEAD"));
  if (!head) return null;
  if (SHA.test(head)) return { commit: head, branch: null }; // detached HEAD
  const ref = head.match(/^ref:\s*(.+)$/)?.[1];
  if (!ref) return null;
  const branch = ref.replace(/^refs\/heads\//, "");
  // A worktree keeps refs in the main repository ("commondir").
  const common = read(path.join(gitDir, "commondir"));
  const refDirs = [gitDir, ...(common ? [path.resolve(gitDir, common)] : [])];
  for (const dir of refDirs) {
    const loose = read(path.join(dir, ref));
    if (loose && SHA.test(loose)) return { commit: loose, branch };
    const packed = read(path.join(dir, "packed-refs"));
    const line = packed?.split("\n").find((l) => l.endsWith(` ${ref}`));
    const sha = line?.split(" ")[0];
    if (sha && SHA.test(sha)) return { commit: sha, branch };
  }
  return null;
}

const SERVER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export function detectVersion({ env = process.env, start = path.dirname(fileURLToPath(import.meta.url)), versionFile = path.join(SERVER_DIR, "version.json") } = {}) {
  for (const key of ENV_KEYS) {
    const value = env[key]?.trim();
    if (value) return { version: value.slice(0, 7), commit: value, branch: null, source: "setting" };
  }
  const git = commitFromGit(findGitDir(start));
  if (git) return { version: git.commit.slice(0, 7), commit: git.commit, branch: git.branch, source: "git" };
  if (versionFile) {
    try {
      const saved = JSON.parse(fs.readFileSync(versionFile, "utf8"));
      if (SHA.test(saved.commit || "")) return { version: saved.commit.slice(0, 7), commit: saved.commit, branch: saved.branch || null, source: "file" };
    } catch {
      // no file, or not readable
    }
  }
  return { version: "dev", commit: null, branch: null, source: "unknown" };
}

// Worked out once at start-up: a deploy restarts the app.
export const APP_VERSION = detectVersion();
