// TizenShelf's own store is released by tizenshelf/tizenshelf's release.yml at a v* tag, and its
// signing jobs wait for the owner's "Approve and deploy" in the `release` environment. When the
// update bot proposes that release, this checks both: the package's build provenance (Sigstore,
// verified by `gh attestation verify` in report.yml) names that workflow at that tag, and the run
// it names was approved by the owner. The pull request then counts as approved by the owner; every
// other check of the gate still applies (scripts/merge-gate.js). Nothing here trusts the pull
// request: the address and hash come from the entry, the rest from GitHub and Sigstore.
"use strict";

const REPO = "tizenshelf/tizenshelf";
const WORKFLOW = ".github/workflows/release.yml";
const RELEASE = /^https:\/\/github\.com\/tizenshelf\/tizenshelf\/releases\/download\/(v\d+\.\d+\.\d+)\/([A-Za-z0-9._-]+\.wgt)$/;

/** The tag and file of a TizenShelf release address, or null for any other address. */
function releaseOf(url) {
  const match = RELEASE.exec(String(url));
  return match ? { tag: match[1], asset: match[2] } : null;
}

/** The run id that the provenance names, when it is a run of release.yml at `tag` in TizenShelf's repository. */
function provenanceRun(attestations, { tag, asset, sha256 }) {
  const reasons = [];
  const result = Array.isArray(attestations) && attestations.length > 0 ? attestations[0].verificationResult : null;
  const cert = result && result.signature && result.signature.certificate;
  if (!cert) return { run: null, reasons: ["The package has no verified build provenance."] };
  if (cert.sourceRepositoryURI !== `https://github.com/${REPO}`) reasons.push("The provenance is not from TizenShelf's repository.");
  if (cert.buildSignerURI !== `https://github.com/${REPO}/${WORKFLOW}@refs/tags/${tag}`) {
    reasons.push(`The provenance is not signed by release.yml at ${tag}.`);
  }
  if (cert.sourceRepositoryRef !== `refs/tags/${tag}` || cert.buildTrigger !== "push") {
    reasons.push(`The provenance is not of the push of ${tag}.`);
  }
  const subjects = (result.statement && result.statement.subject) || [];
  if (!subjects.some((subject) => subject.name === asset && subject.digest && subject.digest.sha256 === sha256)) {
    reasons.push("The provenance does not name this file with this hash.");
  }
  const run = /^https:\/\/github\.com\/tizenshelf\/tizenshelf\/actions\/runs\/(\d+)\/attempts\/\d+$/.exec(cert.runInvocationURI || "");
  if (!run) reasons.push("The provenance names no run of TizenShelf's repository.");
  return { run: run ? Number(run[1]) : null, reasons };
}

/** Whether the owner approved the run's `release` environment (the API's list of approvals). */
function ownerDeployed(approvals, ownerId) {
  return (
    Array.isArray(approvals) &&
    approvals.some(
      (approval) =>
        approval.state === "approved" &&
        approval.user &&
        approval.user.id === ownerId &&
        (approval.environments || []).some((environment) => environment.name === "release")
    )
  );
}

module.exports = { releaseOf, provenanceRun, ownerDeployed, REPO, WORKFLOW };
