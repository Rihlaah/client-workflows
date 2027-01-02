// The promises of the shared workflows, checked on their text: no packages needed to run this.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const folder = new URL("../.github/workflows/", import.meta.url);
const read = (name) => readFileSync(new URL(name, folder), "utf8");
const all = () => readdirSync(folder).filter((name) => name.endsWith(".yml"));
const SHARED = ["check.yml", "build-android.yml", "build-ios.yml"];

/** The text of every step that uses `action`. */
const usesOf = (text, action) =>
  text.split(/^ {6}- /m).filter((part) => part.startsWith(`uses: ${action}@`));

test("every action is pinned to a commit, with its version beside it", () => {
  for (const name of all()) {
    for (const [line] of read(name).matchAll(/^.*\buses:.*$/gm)) {
      assert.match(line, /uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+(\.\d+)*$/, `${name}: ${line}`);
    }
  }
});

test("the shared workflows can only be called", () => {
  for (const name of SHARED) {
    const triggers = /^on:\n((?: {2}.*\n|\n)+)/m.exec(read(name))[1];
    assert.deepEqual(triggers.match(/^ {2}\S+:/gm), ["  workflow_call:"], name);
  }
});

test("the pub cache is never cached", () => {
  for (const name of SHARED) {
    const text = read(name);
    const flutter = usesOf(text, "subosito/flutter-action");
    assert.ok(flutter.length > 0, name);
    for (const step of flutter) assert.match(step, /pub-cache: false/, name);
    assert.doesNotMatch(text, /actions\/cache|\.pub-cache|PUB_CACHE/, name);
  }
});

test("uploaded files are kept for three days", () => {
  const uploads = SHARED.flatMap((name) => usesOf(read(name), "actions/upload-artifact"));
  assert.equal(uploads.length, 2);
  for (const step of uploads) assert.match(step, /retention-days: 3\n/);
});

test("no job gets more than reading the code and asking for an identity", () => {
  for (const name of SHARED) {
    const text = read(name);
    assert.match(text, /^permissions:\n {2}contents: read\n\n/m, name);
    assert.deepEqual([...new Set(text.match(/\S+: write$/gm))], ["id-token: write"], name);
    assert.doesNotMatch(text, /PUB_TOKEN|secrets: inherit/, name);
  }
});

test("the scripts come from the commit of the workflow that runs", () => {
  for (const name of SHARED) {
    const text = read(name);
    const checkouts = usesOf(text, "actions/checkout");
    for (const step of checkouts) assert.match(step, /persist-credentials: false/, name);
    const own = checkouts.filter((step) => step.includes("repository:"));
    assert.equal(own.length, checkouts.length / 2, name);
    for (const step of own) {
      assert.match(step, /repository: \$\{\{ job\.workflow_repository \}\}/, name);
      assert.match(step, /ref: \$\{\{ job\.workflow_sha \}\}/, name);
    }
  }
});

test("no expression is pasted into a shell script", () => {
  for (const name of all()) {
    const scripts = read(name).matchAll(/^( +)(?:- )?run: (\|\n(?:(?:\1 .*)?\n)+|.*)/gm);
    for (const [, , script] of scripts) assert.doesNotMatch(script, /\$\{\{/, name);
  }
});

test("both builds check the release label and give the app its X.Y.Z and the full label", () => {
  for (const name of ["build-android.yml", "build-ios.yml"]) {
    const text = read(name);
    assert.match(text, /RELEASE_LABEL: \$\{\{ inputs\.release-label \}\}/, name);
    assert.match(text, /check-inputs\.mjs" .*\bRELEASE_LABEL$/m, name);
    assert.ok(text.includes('--build-name="${RELEASE_LABEL%%-*}" --dart-define=RELEASE_LABEL="$RELEASE_LABEL"'), name);
  }
});

/** The steps of a workflow, by name. */
const stepsOf = (text) =>
  Object.fromEntries([...text.matchAll(/^ {6}- name: (.+)\n((?: {8}.*\n|\n)*)/gm)].map(([, name, body]) => [name, body]));

test("the Android build is a debug build unless the caller asks for a release", () => {
  const text = read("build-android.yml");
  assert.match(text, /^ {6}build-mode:\n(?: {8}.*\n)*? {8}default: debug\n/m);
  assert.match(text, /BUILD_MODE: \$\{\{ inputs\.build-mode \}\}/);
  assert.match(text, /check-inputs\.mjs" .*\bBUILD_MODE\b/);
  assert.match(text, /name: Build Android \(\$\{\{ inputs\.build-mode \}\}\)/);
});

test("the debug key is only for debug builds and the release key only for release builds", () => {
  const steps = stepsOf(read("build-android.yml"));
  const modes = {
    debug: ["Write the fixed debug key", "Check the application id and the debug key of the APK"],
    release: ["Write the release key", "Check the application id and the signature of the release APK"],
  };
  for (const [mode, names] of Object.entries(modes)) {
    for (const name of names) assert.match(steps[name] ?? "", new RegExp(`^ {8}if: inputs\\.build-mode == '${mode}'$`, "m"), name);
  }
  assert.match(steps["Write the release key"], /run: node "\$SCRIPTS\/release-key\.mjs"/);
  assert.match(steps["Check the application id and the signature of the release APK"], /release-apk\.mjs"/);
});

test("the release key is removed from the checkout, also after a failure, once the APK is checked", () => {
  const text = read("build-android.yml");
  const step = stepsOf(text)["Remove the release key"] ?? "";
  assert.match(step, /if: always\(\) && inputs\.build-mode == 'release'/);
  assert.match(step, /rm -f android\/key\.properties android\/app\/release\.keystore/);
  assert.ok(text.indexOf("name: Remove the release key") > text.indexOf("release-apk.mjs"));
});

test("the release secrets are optional and reach a step through its environment only", () => {
  const text = read("build-android.yml");
  for (const name of ["KEYSTORE_BASE64", "KEYSTORE_PASSWORD", "KEY_ALIAS", "KEY_PASSWORD"]) {
    assert.match(text, new RegExp(`^ {6}ANDROID_${name}:\\n {8}required: false$`, "m"), name);
  }
  assert.doesNotMatch(text, /set -x|echo .*\$\{?ANDROID_KEY/);
  assert.match(text, /symbols-file-name:\n {8}description: .*\n {8}value: \$\{\{ jobs\.build\.outputs\.symbols-file-name \}\}/);
});

test("both builds take the extra dart-defines and the optional app keys", () => {
  for (const workflow of ["build-android.yml", "build-ios.yml"]) {
    const text = read(workflow);
    assert.match(text, /^ {6}dart-defines:\n {8}description: .*\n {8}type: string\n/m, workflow);
    assert.match(text, /DART_DEFINES: \$\{\{ inputs\.dart-defines \}\}/, workflow);
    for (const name of ["POSTHOG_API_KEY", "SENTRY_DSN"]) {
      assert.match(text, new RegExp(`^ {6}${name}:\\n {8}required: false$`, "m"), `${workflow} ${name}`);
      assert.ok(text.includes(`${name}: \${{ secrets.${name} }}`), `${workflow} ${name}`);
    }
  }
});

test("the iPhone export stays ad hoc", () => {
  assert.match(read("build-ios.yml"), /<key>method<\/key>\n +<string>ad-hoc<\/string>/);
});
