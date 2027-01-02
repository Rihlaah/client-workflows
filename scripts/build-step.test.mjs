// Runs steps of the workflows as GitHub runs them, with a fake flutter and git.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");

/** The shell script of the first step of a workflow that holds `marker`. */
function stepScript(name, marker) {
  const step = workflow(name).split(/^ {6}- /m).find((part) => marker.test(part));
  const [, block] = /^ {8}run: \|\n((?:(?: {10}.*)?\n)+)/m.exec(`${step}\n`);
  return block.replace(/^ {10}/gm, "");
}

const bin = mkdtempSync(join(tmpdir(), "build-step-"));
after(() => rmSync(bin, { recursive: true }));
const fake = (command, script) => {
  writeFileSync(join(bin, command), `#!/bin/sh\n${script}\n`);
  chmodSync(join(bin, command), 0o755);
};
fake("git", '[ "$1" = rev-list ] && echo 57 || echo abc1234');
fake("flutter", 'printf "%s\\n" "$@" > "$ARGUMENTS_FILE"');

const runStep = (name, marker, env, cwd = bin) =>
  spawnSync("bash", ["-e", "-c", stepScript(name, marker)], {
    cwd,
    env: { PATH: `${bin}:${process.env.PATH}`, SCRIPTS: fileURLToPath(new URL(".", import.meta.url)), ...env },
    encoding: "utf8",
  });

/** The arguments `flutter` gets from the build step of a workflow. */
function flutterArguments(name, env) {
  const file = join(bin, "arguments");
  rmSync(file, { force: true });
  const result = runStep(name, /^ +flutter build /m, {
    ARGUMENTS_FILE: file,
    APP_FLAVOR: "dev",
    APP_ENV: "dev",
    BUILD_MODE: "debug",
    RELEASE_LABEL: "",
    DART_DEFINES: "",
    SUPABASE_URL: "https://example.invalid",
    SUPABASE_ANON_KEY: "anonymous",
    POSTHOG_API_KEY: "",
    SENTRY_DSN: "",
    ...env,
  });
  assert.equal(result.status, 0, result.stderr);
  return readFileSync(file, "utf8").split("\n").slice(0, -1);
}

const DEFINES = [
  "--dart-define=APP_ENV=dev",
  "--dart-define=SUPABASE_URL=https://example.invalid",
  "--dart-define=SUPABASE_ANON_KEY=anonymous",
  "--dart-define=BUILD_SHA=abc1234",
];

const ANDROID_DEBUG = ["build", "apk", "--no-pub", "--debug", "--flavor", "dev", "--build-number=57", ...DEFINES];

const IOS = [
  ...["build", "ipa", "--no-pub", "--release", "--flavor", "dev"],
  "--export-options-plist=ios/ExportOptions.plist",
  "--build-number=57",
  DEFINES[0],
  "--dart-define=IOS_PUSH=true",
  ...DEFINES.slice(1),
];

test("a caller that passes nothing new gets the debug APK command as before", () => {
  assert.deepEqual(flutterArguments("build-android.yml", {}), ANDROID_DEBUG);
});

test("a caller that passes nothing new gets the iPhone command as before", () => {
  assert.deepEqual(flutterArguments("build-ios.yml", {}), IOS);
});

test("a release label gives the debug APK its X.Y.Z and the full label", () => {
  const expected = [
    ...ANDROID_DEBUG.slice(0, 7),
    "--build-name=1.2.0",
    "--dart-define=RELEASE_LABEL=1.2.0-dev.4",
    ...DEFINES,
  ];
  assert.deepEqual(flutterArguments("build-android.yml", { RELEASE_LABEL: "1.2.0-dev.4" }), expected);
});

test("a release APK is obfuscated, keeps its symbols and has the version and defines of a debug one", () => {
  const release = ["--release", "--obfuscate", "--split-debug-info=build/debug-info"];
  const expected = [...ANDROID_DEBUG.slice(0, 3), ...release, ...ANDROID_DEBUG.slice(4)];
  assert.deepEqual(flutterArguments("build-android.yml", { BUILD_MODE: "release" }), expected);
});

const RELEASE_SECRETS = [
  ...["ANDROID_KEYSTORE_BASE64", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS", "ANDROID_KEY_PASSWORD"],
];

test("each build mode asks for its own signing secrets", () => {
  const base = { SUPABASE_URL: "u", SUPABASE_ANON_KEY: "k", GOOGLE_SERVICES_JSON: "{}" };
  const debug = { ...base, BUILD_MODE: "debug", ANDROID_DEBUG_KEYSTORE_BASE64: "d" };
  const release = { ...base, BUILD_MODE: "release", ...Object.fromEntries(RELEASE_SECRETS.map((name) => [name, "x"])) };
  const check = (env) => runStep("build-android.yml", /^name: Check the secrets$/m, env);
  for (const env of [debug, release]) assert.equal(check(env).status, 0, check(env).stdout);
  for (const name of RELEASE_SECRETS) {
    const result = check({ ...release, [name]: "" });
    assert.equal(result.status, 1, name);
    assert.equal(result.stdout, `::error::set the secret ${name}\n`);
  }
  assert.equal(check({ ...debug, ANDROID_DEBUG_KEYSTORE_BASE64: "" }).status, 1);
});

/** Runs "Name the APK" on the files a build of `mode` leaves, and gives the outputs and the artifact. */
function nameFiles(mode) {
  const app = mkdtempSync(join(bin, "app-"));
  writeFileSync(join(app, "pubspec.yaml"), "version: 1.2.3+4\n");
  mkdirSync(join(app, "build/app/outputs/flutter-apk"), { recursive: true });
  writeFileSync(join(app, `build/app/outputs/flutter-apk/app-dev-${mode}.apk`), mode);
  if (mode === "release") {
    mkdirSync(join(app, "build/debug-info"));
    writeFileSync(join(app, "build/debug-info/app.android-arm64.symbols"), "symbols");
  }
  const env = { APP_FLAVOR: "dev", BUILD_MODE: mode, FILE_PREFIX: "example", RELEASE_LABEL: "" };
  const files = { GITHUB_OUTPUT: join(app, "outputs"), GITHUB_WORKSPACE: app };
  const result = runStep("build-android.yml", /^name: Name the APK$/m, { ...env, ...files }, app);
  assert.equal(result.status, 0, result.stderr);
  const outputs = Object.fromEntries(readFileSync(files.GITHUB_OUTPUT, "utf8").trim().split("\n").map((l) => l.split("=")));
  return { outputs, artifact: readdirSync(join(app, "build/archive-files")).sort(), app };
}

test("the artifact of a debug build holds the APK alone", () => {
  const { outputs, artifact } = nameFiles("debug");
  assert.deepEqual(artifact, ["example-1.2.3-b57-abc1234.apk"]);
  assert.equal(outputs["file-name"], artifact[0]);
  assert.equal(outputs["symbols-file-name"], "");
  assert.equal(outputs["artifact-name"], "example-android");
});

test("the artifact of a release build also holds the zipped debug symbols", () => {
  const { outputs, artifact, app } = nameFiles("release");
  assert.deepEqual(artifact, ["example-1.2.3-b57-abc1234-symbols.zip", "example-1.2.3-b57-abc1234.apk"]);
  assert.equal(outputs["symbols-file-name"], artifact[0]);
  assert.equal(outputs["file-name"], artifact[1]);
  const zipped = spawnSync("unzip", ["-Z1", join(app, "build/archive-files", artifact[0])], { encoding: "utf8" });
  assert.equal(zipped.stdout, "app.android-arm64.symbols\n");
});

const EXTRA = { DART_DEFINES: "ROOM_SCAN_ENABLED=true\nSCAN_REGION=eu", POSTHOG_API_KEY: "phc_1", SENTRY_DSN: "https://k@s/1" };
const EXTRA_ARGUMENTS = [
  "--dart-define=ROOM_SCAN_ENABLED=true",
  "--dart-define=SCAN_REGION=eu",
  "--dart-define=POSTHOG_API_KEY=phc_1",
  "--dart-define=SENTRY_DSN=https://k@s/1",
];

test("the dart-defines input and the app keys are added to the build command", () => {
  assert.deepEqual(flutterArguments("build-android.yml", EXTRA), [...ANDROID_DEBUG, ...EXTRA_ARGUMENTS]);
  assert.deepEqual(flutterArguments("build-ios.yml", EXTRA), [...IOS, ...EXTRA_ARGUMENTS]);
});

test("an app key that the caller does not have is left out", () => {
  const only = { SENTRY_DSN: "s" };
  assert.deepEqual(flutterArguments("build-android.yml", only), [...ANDROID_DEBUG, "--dart-define=SENTRY_DSN=s"]);
  assert.deepEqual(flutterArguments("build-ios.yml", only), [...IOS, "--dart-define=SENTRY_DSN=s"]);
});

/** Runs "Check the inputs" of a workflow with good inputs and `changes`. */
const checkTheInputs = (name, changes) =>
  runStep(name, /^name: Check the inputs$/m, {
    APP_FLAVOR: "dev",
    APPLICATION_ID: "nl.example.app.dev",
    IOS_BUNDLE_ID: "nl.example.app.dev",
    FILE_PREFIX: "example",
    PIN_FILE: "packages.develop.json",
    BUILD_MODE: "debug",
    RELEASE_LABEL: "",
    DART_DEFINES: "",
    ...changes,
  });

test("a dart-defines input that is not allowed stops a build at the check of the inputs", () => {
  for (const name of ["build-android.yml", "build-ios.yml"]) {
    assert.equal(checkTheInputs(name, { DART_DEFINES: "A=1 B=2" }).status, 0);
    for (const DART_DEFINES of ["APP_ENV=prod", "A=$(id)", "--obfuscate"]) {
      const result = checkTheInputs(name, { DART_DEFINES });
      assert.equal(result.status, 1, DART_DEFINES);
      assert.match(result.stderr, /^::error::dart-defines: /);
    }
  }
});
