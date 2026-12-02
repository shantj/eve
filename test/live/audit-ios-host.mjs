// Independent of the runner: re-export Apple's own result files and compare with the signed receipt.
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
const exec = promisify(execFile),
  proof = JSON.parse(await readFile(process.argv[2]));
const base = resolve(process.argv[3]),
  out = process.argv[4],
  hash = (v) => createHash("sha256").update(v).digest("hex");
if (out) await mkdir(out, { recursive: true });
const archive = async (args) =>
  (
    await exec("/usr/bin/xcrun", ["xcresulttool", ...args], {
      maxBuffer: 8000000,
    })
  ).stdout;
const reports = [];
for (const side of ["baseline", "checks"]) {
  const checks = proof.verification[side],
    r = join(base, checks[0].result),
    summary = JSON.parse(
      await archive(["get", "test-results", "summary", "--path", r]),
    );
  assert.equal(hash(JSON.stringify(summary)), checks[0].summaryHash);
  assert.equal(summary.passedTests, checks.filter((c) => c.passed).length);
  assert.equal(summary.failedTests, checks.filter((c) => !c.passed).length);
  assert.equal(
    summary.devicesAndConfigurations[0].device.deviceId,
    checks[0].deviceId,
  );
  const dump = await mkdtemp(join(tmpdir(), "eve-reexport-"));
  let count = 0;
  try {
    await archive([
      "export",
      "attachments",
      "--path",
      r,
      "--output-path",
      dump,
      "--filter",
      "*.png",
    ]);
    const manifest = JSON.parse(await readFile(join(dump, "manifest.json")));
    for (const [i, t] of checks.entries())
      if (t.passed) {
        const row = manifest.find(
          (v) =>
            v.testIdentifier === "AcceptanceTests/testCase" + (i + 1) + "()",
        );
        assert.ok(row);
        for (const f of t.frames) {
          const label = "frame-" + (i + 1) + "-" + f.step;
          const att = row.attachments.filter(
            (a) =>
              a.deviceId === t.deviceId &&
              (a.suggestedHumanReadableName.startsWith(label + "_") ||
                a.suggestedHumanReadableName === label + ".png"),
          );
          assert.equal(att.length, 1);
          const bytes = await readFile(join(dump, att[0].exportedFileName));
          assert.equal(hash(bytes), f.hash);
          count++;
          if (out && side === "checks")
            await writeFile(join(out, label + ".png"), bytes);
        }
      }
  } finally {
    await rm(dump, { recursive: true, force: true });
  }
  reports.push({
    side,
    result: summary.result,
    passed: summary.passedTests,
    failed: summary.failedTests,
    device: checks[0].deviceId,
    os: checks[0].osBuild,
    frames: count,
    summaryHash: checks[0].summaryHash,
  });
}
assert.ok(
  reports[0].failed > 0 && reports[1].failed === 0 && reports[1].frames > 0,
);
const git = async (...args) =>
  (
    await exec("/usr/bin/git", [
      "--no-optional-locks",
      "-C",
      proof.repository.dir,
      ...args,
    ])
  ).stdout;
assert.equal((await git("rev-parse", "HEAD")).trim(), proof.repository.head);
assert.equal(
  (await git("branch", "--show-current")).trim(),
  proof.repository.branch,
);
const changes = (await git("status", "--porcelain", "--untracked-files=all"))
  .trimEnd()
  .split("\n");
assert.deepEqual(changes, [
  " M Journal.swift",
  "MM notes.txt",
  "?? scratch.txt",
]);
const audit = { mission: proof.mission, reports, changes };
if (out)
  await writeFile(
    join(out, "audit.json"),
    JSON.stringify(audit, null, 2) + "\n",
  );
console.log(JSON.stringify(audit));
