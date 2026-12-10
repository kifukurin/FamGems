// Fails if any committed file, or any commit message being added, contains
// a word from the PERSONAL_WORDS secret (one word or phrase per line).
// It reports only WHERE a match is, never the word itself, so the log
// of this public repository can't leak it.
//
// Usage: PERSONAL_WORDS="..." node scripts/check-personal-info.mjs [base-commit]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const words = (process.env.PERSONAL_WORDS || "")
  .split(/\r?\n|,/)
  .map((w) => w.trim().toLowerCase())
  .filter((w) => w.length >= 3);

if (words.length === 0) {
  // Fail closed: without the list we can't prove the change is clean.
  console.error("PERSONAL_WORDS is empty or missing, so the check can't run. Failing to stay safe.");
  process.exit(1);
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
// Whole-word matching: a short word like "ann" must not match "annual".
// A match must not have a letter or digit directly before or after it.
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns = words.map((w) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(w)}(?![\\p{L}\\p{N}])`, "iu"));
const matches = (text) => patterns.some((p) => p.test(text));

let problems = 0;

// 1. Every file in the repository, line by line.
for (const file of git("ls-files", "-z").split("\0").filter(Boolean)) {
  let content;
  try {
    content = readFileSync(file);
  } catch {
    continue; // deleted in the working tree
  }
  if (content.includes(0)) continue; // binary file (images): skipped here
  content.toString("utf8").split("\n").forEach((line, i) => {
    if (matches(line)) {
      console.error(`Personal word found in ${file}, line ${i + 1}`);
      problems++;
    }
  });
  if (matches(file)) {
    console.error("Personal word found in a file name (name hidden)");
    problems++;
  }
}

// 2. Commit messages and author details of the new commits.
const base = process.argv[2];
const range = base && !/^0+$/.test(base) ? `${base}..HEAD` : "HEAD";
const log = git("log", "--format=%H%x00%an%x00%ae%x00%B%x01", range);
for (const entry of log.split("\x01").map((e) => e.trim()).filter(Boolean)) {
  const [sha, ...rest] = entry.split("\0");
  if (matches(rest.join("\n"))) {
    console.error(`Personal word found in commit ${sha.slice(0, 7)} (message or author)`);
    problems++;
  }
}

if (problems > 0) {
  console.error(`\n${problems} problem(s). Remove the personal details and try again.`);
  process.exit(1);
}
console.log(`Checked ${words.length} personal words: nothing found.`);
