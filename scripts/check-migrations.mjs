// Flags database changes that could break the live app (see CLAUDE.md:
// migrations must be backward-compatible).
//
// Fails when, compared with the base commit:
//   1. an existing migration file was edited or deleted (it may already have
//      run on the real database, so changing it does nothing there and hides
//      what really happened), or
//   2. a new migration removes or changes something the live app may still use:
//      DROP, RENAME, TRUNCATE, ALTER COLUMN ... TYPE / SET NOT NULL.
//
// A risky line that has had its second look can be allowed by ending it with
//   -- safe: <why the live app keeps working>
// That comment shows up in the pull request for review.
//
// Usage: node scripts/check-migrations.mjs <base-sha>
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const DIR = "supabase/migrations/";
const base = process.argv[2];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

const hasBase =
  base &&
  !/^0+$/.test(base) &&
  (() => {
    try {
      git("cat-file", "-e", `${base}^{commit}`);
      return true;
    } catch {
      return false;
    }
  })();

let problems = 0;
const report = (msg) => {
  problems++;
  console.log(`::error::${msg}`);
};

// Which migration files are new, and which existing ones changed?
let added = [];
if (hasBase) {
  for (const line of git("diff", "--name-status", "--no-renames", base, "HEAD", "--", DIR).split("\n")) {
    if (!line.trim()) continue;
    const [status, file] = line.split("\t");
    if (status === "A") added.push(file);
    else report(`${file}: an existing migration was ${status === "D" ? "deleted" : "edited"}. Add a new migration instead.`);
  }
} else {
  // No usable base (first push): check every migration.
  added = git("ls-files", DIR).split("\n").filter(Boolean);
}

const RISKY = [
  [/\bdrop\s+(table|column|view|function|type|schema|index|policy|trigger|constraint)\b/i, "removes something"],
  [/\brename\b/i, "renames something"],
  [/\btruncate\b/i, "empties a table"],
  [/\balter\s+column\b[^;]*\b(type|set\s+not\s+null)\b/i, "changes a column the app may rely on"],
];

for (const file of added.filter((f) => f.endsWith(".sql"))) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((raw, i) => {
    // Ignore comments and quoted names/text, e.g. a policy called "owners rename ...".
    const code = raw.split("--")[0].replace(/"[^"]*"|'[^']*'/g, "''");
    if (/--\s*safe:\s*\S/.test(raw)) return;
    for (const [re, what] of RISKY) {
      if (re.test(code)) {
        report(`${file}:${i + 1}: ${what}. Is the live app still OK? If so, end the line with "-- safe: <reason>".`);
        break;
      }
    }
  });
}

if (problems) {
  console.log(`${problems} migration problem(s) found.`);
  process.exit(1);
}
console.log(`Checked ${added.length} new migration file(s): nothing risky.`);
