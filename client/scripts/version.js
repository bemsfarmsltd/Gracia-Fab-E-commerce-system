import fs from "node:fs";
import path from "node:path";
import process from "node:process";

// Which commit the website is built from, worked out at build time, so a
// deploy can be confirmed: www.graciafab.com/version.json and the
// <meta name="app-version"> tag. Same order as the API
// (server/utils/appVersion.js):
//   1. a build setting: APP_VERSION / VITE_APP_VERSION (or a platform's own)
//   2. the git checkout being built, read from the .git folder (no git program needed)
//   3. "dev"

const ENV_KEYS = ["APP_VERSION", "VITE_APP_VERSION", "VERCEL_GIT_COMMIT_SHA", "SOURCE_COMMIT", "GIT_COMMIT", "COMMIT_SHA"];
const SHA = /^[0-9a-f]{40}$/i;

const read = (file) => {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
};

function findGitDir(start, levels = 5) {
  let dir = start;
  for (let i = 0; i <= levels; i += 1) {
    const candidate = path.join(dir, ".git");
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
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

function commitFromGit(gitDir) {
  if (!gitDir) return null;
  const head = read(path.join(gitDir, "HEAD"));
  if (!head) return null;
  if (SHA.test(head)) return { commit: head, branch: null };
  const ref = head.match(/^ref:\s*(.+)$/)?.[1];
  if (!ref) return null;
  const branch = ref.replace(/^refs\/heads\//, "");
  const common = read(path.join(gitDir, "commondir"));
  for (const dir of [gitDir, ...(common ? [path.resolve(gitDir, common)] : [])]) {
    const loose = read(path.join(dir, ref));
    if (loose && SHA.test(loose)) return { commit: loose, branch };
    const line = read(path.join(dir, "packed-refs"))?.split("\n").find((l) => l.endsWith(` ${ref}`));
    const sha = line?.split(" ")[0];
    if (sha && SHA.test(sha)) return { commit: sha, branch };
  }
  return null;
}

export function buildVersion({ env = process.env, start = process.cwd() } = {}) {
  const builtAt = new Date().toISOString();
  for (const key of ENV_KEYS) {
    const value = env[key]?.trim();
    if (value) return { version: value.slice(0, 7), commit: value, branch: null, source: "setting", builtAt };
  }
  const git = commitFromGit(findGitDir(start));
  if (git) return { version: git.commit.slice(0, 7), commit: git.commit, branch: git.branch, source: "git", builtAt };
  return { version: "dev", commit: null, branch: null, source: "unknown", builtAt };
}
