// Runs after `npm install` (package.json "postinstall"). Writes the commit
// being deployed to server/version.json, for hosts that install inside the
// git checkout but then run the app from a copy without the .git folder
// (Hostinger's API did: /health said versionSource "unknown").
// Never fails the install: if no commit is found, nothing is written.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectVersion } from "../utils/appVersion.js";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "version.json");

try {
  // Not from an older version.json: only a setting or the checkout itself.
  const v = detectVersion({ versionFile: null });
  if (v.commit) {
    fs.writeFileSync(file, `${JSON.stringify({ commit: v.commit, branch: v.branch, writtenAt: new Date().toISOString() }, null, 2)}\n`);
    console.log(`version.json: ${v.version} (${v.source})`);
  } else {
    console.log("version.json: no commit found, skipped");
  }
} catch (err) {
  console.log(`version.json: skipped (${err.message})`);
}
