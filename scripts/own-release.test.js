// Run with: node --test scripts/
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { releaseOf, provenanceRun, ownerDeployed } = require("./own-release.js");

const SHA = "32f5d1f94d6ec9e9e551d6fd480d484320782a90c4bbd8b4d7dab430a1ab9fbb";
const FILE = { tag: "v0.7.0", asset: "tizenshelf-store-unsigned.wgt", sha256: SHA };
// What `gh attestation verify --format json` and the approvals API answered for v0.7.0 (cut short).
const attestation = (cert = {}, subject = [{ name: FILE.asset, digest: { sha256: SHA } }]) => [
  {
    verificationResult: {
      signature: {
        certificate: {
          runInvocationURI: "https://github.com/tizenshelf/tizenshelf/actions/runs/48132465122/attempts/1",
          sourceRepositoryRef: "refs/tags/v0.7.0",
          buildSignerURI: "https://github.com/tizenshelf/tizenshelf/.github/workflows/release.yml@refs/tags/v0.7.0",
          buildTrigger: "push",
          sourceRepositoryURI: "https://github.com/tizenshelf/tizenshelf",
          ...cert
        }
      },
      statement: { subject }
    }
  }
];
const OWNER = 362398322;
const approvals = (change = {}) => [
  { state: "approved", user: { id: OWNER, login: "voidnpe" }, environments: [{ name: "release" }], ...change }
];

test("a release of TizenShelf's repository is read from its address, nothing else is", () => {
  assert.deepEqual(releaseOf(`https://github.com/tizenshelf/tizenshelf/releases/download/v0.7.0/${FILE.asset}`), {
    tag: "v0.7.0",
    asset: FILE.asset
  });
  assert.equal(releaseOf(`https://github.com/someone/tizenshelf/releases/download/v0.7.0/${FILE.asset}`), null);
  assert.equal(releaseOf(`https://github.com/tizenshelf/tizenshelf/releases/download/main/${FILE.asset}`), null);
  assert.equal(releaseOf("https://example.invalid/x.wgt"), null);
});

test("the v0.7.0 release: provenance of release.yml at its tag, deployed by the owner", () => {
  assert.deepEqual(provenanceRun(attestation(), FILE), { run: 48132465122, reasons: [] });
  assert.equal(ownerDeployed(approvals(), OWNER), true);
});

test("provenance of anything else does not count", () => {
  const refused = (cert, pattern, subject) => {
    const { reasons } = provenanceRun(attestation(cert, subject), FILE);
    assert.ok(reasons.some((reason) => pattern.test(reason)), reasons.join(" | "));
  };
  // Another workflow of the repository, run at the same tag, can build and attest a file too.
  refused({ buildSignerURI: "https://github.com/tizenshelf/tizenshelf/.github/workflows/ci.yml@refs/tags/v0.7.0" }, /release\.yml/);
  refused({ buildSignerURI: "https://github.com/tizenshelf/tizenshelf/.github/workflows/release.yml@refs/heads/main" }, /release\.yml/);
  refused({ sourceRepositoryRef: "refs/tags/v0.6.0" }, /push of v0\.7\.0/);
  refused({ buildTrigger: "workflow_dispatch" }, /push of v0\.7\.0/);
  refused({ sourceRepositoryURI: "https://github.com/someone/tizenshelf" }, /repository/);
  refused({}, /this file with this hash/, [{ name: FILE.asset, digest: { sha256: "0".repeat(64) } }]);
  refused({}, /this file with this hash/, [{ name: "other.wgt", digest: { sha256: SHA } }]);
  refused({ runInvocationURI: "https://github.com/someone/tizenshelf/actions/runs/1/attempts/1" }, /no run/);
  assert.deepEqual(provenanceRun(null, FILE).reasons, ["The package has no verified build provenance."]);
  assert.deepEqual(provenanceRun([], FILE).reasons, ["The package has no verified build provenance."]);
});

test("only the owner's approval of the release environment counts", () => {
  assert.equal(ownerDeployed(approvals({ user: { id: 1 } }), OWNER), false);
  assert.equal(ownerDeployed(approvals({ state: "rejected" }), OWNER), false);
  assert.equal(ownerDeployed(approvals({ environments: [{ name: "catalog-merge" }] }), OWNER), false);
  assert.equal(ownerDeployed([], OWNER), false);
  assert.equal(ownerDeployed(null, OWNER), false);
});
