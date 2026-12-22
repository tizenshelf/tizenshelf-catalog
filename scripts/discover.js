// What discover.yml decides with plain code, so a test covers it: which pull requests of this
// repository add an app (the roster skips their apps), and the final text of a proposed entry once
// its screenshots made by TizenShelf have a commit to be served from. No network here.
"use strict";

const crypto = require("node:crypto");

const ID = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
/** The commit placeholder the tools write into a TizenShelf screenshot's address. */
const PLACEHOLDER = "0".repeat(40);

/**
 * The roster's --pulls list from GitHub's pull requests: each open one that adds an app, and each
 * closed one of this repository that adds an app and was not merged (the owner said no to it).
 * A closed one from a fork says nothing: anyone can open and close it.
 * `upstreams` maps a pull request number to the source its entry names, when it could be read.
 */
function addPulls(pulls, upstreams = {}) {
  const out = [];
  for (const pr of pulls) {
    const match = /(?:^|\/)add-([a-z0-9-]{3,40})$/.exec(pr.head?.ref ?? "");
    if (!match || !ID.test(match[1])) continue;
    if (pr.state !== "open" && (pr.merged_at || pr.head.repo?.id !== pr.base.repo.id)) continue;
    const upstream = upstreams[pr.number];
    out.push({
      number: pr.number,
      open: pr.state === "open",
      id: match[1],
      ...(typeof upstream === "string" && upstream.length <= 214 ? { upstream } : {}),
    });
  }
  return out;
}

/**
 * The entry's text with each TizenShelf screenshot served from `commit`. Every such screenshot must
 * be one of `files` ({ name: "<id>/<n>.jpg", data }), the same size and hash, and every file must be
 * used; anything else is refused, so the pull request never pins a picture it does not carry.
 */
function pinFrames(text, commit, files) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("not a commit id");
  const entry = JSON.parse(text);
  if (!ID.test(entry.id)) throw new Error("not an entry id");
  const byName = new Map(files.map((file) => [file.name, file.data]));
  const used = new Set();
  for (const shot of entry.screenshots ?? []) {
    // A frame pinned in an earlier run already names its commit: it stays as it is.
    if (shot.by !== "tizenshelf" || !shot.url.includes(`/${PLACEHOLDER}/`)) continue;
    // The file's name after the placeholder, <entry id>/<1 to 9>.jpg, compared as text.
    const name = shot.url.split(`/${PLACEHOLDER}/screenshots/`)[1] ?? "";
    const fits = name.startsWith(`${entry.id}/`) && /^[1-9]\.jpg$/.test(name.slice(entry.id.length + 1));
    const data = fits && byName.get(name);
    if (!data) throw new Error(`${entry.id}: a screenshot by TizenShelf has no file`);
    const sha256 = crypto.createHash("sha256").update(data).digest("hex");
    if (data.length !== shot.size || sha256 !== shot.sha256) throw new Error(`${entry.id}: ${name} does not match its pin`);
    shot.url = shot.url.replace(`/${PLACEHOLDER}/`, `/${commit}/`);
    used.add(name);
  }
  if (used.size !== byName.size) throw new Error(`${entry.id}: a screenshot file is not in the entry`);
  return JSON.stringify(entry, null, 2) + "\n";
}

module.exports = { addPulls, pinFrames, PLACEHOLDER };
