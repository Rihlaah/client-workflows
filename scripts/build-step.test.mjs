// Runs the build step of each workflow with a fake flutter and git, and reads the command it makes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");

/** The shell script of the step that runs `flutter build`. */
function buildScript(name) {
  const step = workflow(name).split(/^ {6}- /m).find((part) => /^ +flutter build /m.test(part));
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

/** The arguments `flutter` gets from the build step of a workflow, run as GitHub runs it. */
function flutterArguments(name, env) {
  const file = join(bin, "arguments");
  rmSync(file, { force: true });
  execFileSync("bash", ["-e", "-c", buildScript(name)], {
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      ARGUMENTS_FILE: file,
      SCRIPTS: fileURLToPath(new URL(".", import.meta.url)),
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
    },
    stdio: "pipe",
  });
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
