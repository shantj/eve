// Regression of the harness's UI instructions, not a Copilot preview or a product.
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { makeSource, inspect } from "../../src/ios.mjs";
import { validate } from "../../src/roles.mjs";
const dir = await mkdtemp(join(tmpdir(), "eve-ui-regression-"));
const step = (action, target = "", value = "") => ({ action, target, value });
const steps = [
  step("swipeLeft"),
  step("expectExists", "wish"),
  step("type", "wish", "Read a book"),
  step("tap", "done"),
  step("expectKeyboardHidden"),
  step("expectValue", "wish", "Read a book"),
  step("expectLabel", "preview", "Public greeting"),
  step("tap", "include"),
  step("expectLabel", "preview", "Read a book"),
  step("swipeRight"),
  step("expectLabel", "front", "Open the gift"),
];
const goal = { id: "public", target: "Keep the draft private until selected" };
const walkPlan = validate(
  "planWalk",
  { scenarios: [{ id: "public", requirement: goal.target, steps }] },
  { localGoals: [goal] },
);
const s = {
  identity: {
    bundleId: "org.eve.harness.keyboardaudit",
    version: "1.0",
    buildNumber: "1",
  },
  spec: { title: "EVE UI Regression" },
  acceptance: { criteria: [] },
  walkPlan,
  core: { swift: "import Foundation" },
  ui: {
    swift: String.raw`import SwiftUI
struct ProductView: View {
    @State private var draft = ""
    @State private var include = false
    @FocusState private var editing: Bool
    var body: some View {
        TabView {
            Text("Open the gift").accessibilityIdentifier("front")
            VStack {
                TextField("Wish", text: $draft).focused($editing).accessibilityIdentifier("wish")
                Button("Done") { editing = false }.accessibilityIdentifier("done")
                Button("Include wish") { include.toggle() }.accessibilityIdentifier("include")
                Text(include ? draft : "Public greeting").accessibilityIdentifier("preview")
            }.padding()
        }.tabViewStyle(.page)
    }
}
`,
  },
};
const r = await inspect(s, dir, await makeSource(s));
console.log({
  passed: r.passed,
  device: r.device,
  evidence: dir,
  reason: r.reason,
});
assert.ok(r.passed);
assert.ok(r.runtime?.includes("iOS-"));
assert.deepEqual(
  r.scenarios[0].frames.map((f) => f.step),
  [2, 7, 9, 11],
);
assert.ok(
  r.scenarios[0].frames.every((f) => /^[a-f0-9]{64}$/.test(f.imageHash)),
);
// Optional live regression of the same-candidate supplemental runner and crash recovery checkpoint.
if (process.argv.includes("--recheck")) {
  const { readFile, mkdir } = await import("node:fs/promises");
  const { openPulls } = await import("../../src/pulls.mjs");
  const { collectJourney } = await import("../../src/ios-journey.mjs");
  const { verifiedJourney } = await import("../../src/walkthrough.mjs");
  const { sha } = await import("../../src/files.mjs");
  const { cp } = await import("node:fs/promises");
  const target = join(dir, "evidence/v1");
  await mkdir(target, { recursive: true });
  await cp(join(dir, "tested-source.zip"), join(target, "tested-source.zip"));
  const bytes = await readFile(join(target, "tested-source.zip"));
  const state = {
    ...s,
    evidence: r,
    pull: await openPulls(join(dir, "engineering/v1"), bytes),
    attempt: 1,
  };
  const receipt = await collectJourney(state, target);
  const ref = {
    folder: receipt.folder,
    hash: sha(await readFile(join(target, receipt.folder, "receipt.json"))),
  };
  const verified = await verifiedJourney(dir, state, ref);
  assert.equal(verified.appHash, r.appHash);
  assert.equal(verified.voiceOver, "unobserved");
  assert.deepEqual(
    verified.profiles.map((p) => p.journeys[0].frames.length),
    [4, 4],
  );
  assert.deepEqual(await collectJourney(state, target), receipt);
  console.log({
    profiles: verified.profiles.map((p) => p.size),
    recovered: receipt.folder,
  });
}
