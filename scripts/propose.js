// What propose.yml accepts from the person who starts it: a branch of this repository to offer as
// a pull request from the bot, and its title. Pure checks, no network; the workflow does the rest.
"use strict";

const BRANCH = /^[a-z0-9][a-z0-9._/-]{0,80}$/;

/** A branch name that is safe in a ref, a URL path and a shell word, and is not a protected one. */
function validBranch(name) {
  if (typeof name !== "string" || !BRANCH.test(name)) return false;
  if (name.includes("..") || name.includes("//") || name.endsWith("/") || name.endsWith(".lock")) return false;
  if (name === "main" || name === "gh-pages") return false;
  return !name.startsWith("bot/") && !name.startsWith("refs/");
}

/** One line of at most 60 characters, without control characters. */
function cleanTitle(title) {
  const line = String(title ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return line.slice(0, 60);
}

/** The pull request's text: fixed words and the commit it offers, nothing from the person's input. */
function body(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("not a commit id");
  return [
    "Opened by the bot for the maintainer, so the maintainer can review it.",
    "",
    `Head commit: ${sha}`,
    "",
    "A new push to the branch reaches this pull request only through the propose workflow again.",
  ].join("\n");
}

module.exports = { validBranch, cleanTitle, body };
