// Runs release-apk.mjs with fake Android tools and a real keytool on a keystore made for this run.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("release-apk.mjs", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "release-apk-"));
const SIGNING = { ANDROID_KEYSTORE_PASSWORD: "throwaway-password", ANDROID_KEY_ALIAS: "upload" };
let digest;

function tool(version, name, script) {
  const tools = join(folder, "sdk", "build-tools", version);
  mkdirSync(tools, { recursive: true });
  writeFileSync(join(tools, name), `#!/bin/sh\n${script}\n`);
  chmodSync(join(tools, name), 0o755);
}

before(() => {
  mkdirSync(join(folder, "android", "app"), { recursive: true });
  const keystore = join(folder, "android", "app", "release.keystore");
  const password = SIGNING.ANDROID_KEYSTORE_PASSWORD;
  const key = ["-keystore", keystore, "-storepass", password, "-alias", "upload"];
  const made = ["-keypass", password, "-keyalg", "RSA", "-keysize", "2048", "-validity", "1", "-dname", "CN=test"];
  execFileSync("keytool", ["-genkeypair", ...key, ...made], { stdio: "ignore" });
  digest = createHash("sha256").update(execFileSync("keytool", ["-exportcert", ...key])).digest("hex");
  // An older version of the tools, which must not be used.
  for (const name of ["aapt2", "apksigner"]) tool("9.0.0", name, "exit 9");
  tool("36.0.0", "aapt2", '[ "$2" = packagename ] && echo "$BUILT" || printf "%s\\n" "$BADGING"; exit "$AAPT2_EXIT"');
  tool("36.0.0", "apksigner", 'echo "Signer #1 certificate SHA-256 digest: $SIGNED_BY"; exit "$APKSIGNER_EXIT"');
});

after(() => rmSync(folder, { recursive: true }));

function check(changes = {}) {
  const env = {
    ...process.env,
    ...SIGNING,
    ANDROID_HOME: join(folder, "sdk"),
    APPLICATION_ID: "nl.example.app",
    BUILT: "nl.example.app",
    BADGING: "package: name='nl.example.app'\napplication-label:'Example'",
    SIGNED_BY: digest,
    AAPT2_EXIT: "0",
    APKSIGNER_EXIT: "0",
    ...changes,
  };
  const result = spawnSync(process.execPath, [SCRIPT, "app.apk"], { cwd: folder, env, encoding: "utf8" });
  return { status: result.status, log: result.stdout + result.stderr };
}

test("the app, not debuggable and signed with the release key, passes and shows its certificate", () => {
  const { status, log } = check();
  assert.equal(status, 0, log);
  assert.match(log, new RegExp(`certificate SHA-256 digest: ${digest}`));
});

const REFUSED = {
  "another application id": [{ BUILT: "nl.example.app.dev" }, /the APK is nl\.example\.app\.dev, not nl\.example\.app/],
  "a debuggable APK": [{ BADGING: "package: name='x'\napplication-debuggable" }, /debuggable/],
  "an APK signed with another key": [{ SIGNED_BY: "0".repeat(64) }, /not signed with the release key/],
  "an APK whose signature does not verify": [{ APKSIGNER_EXIT: "1" }, /apksigner failed/],
  "an APK that cannot be read": [{ AAPT2_EXIT: "1" }, /aapt2 failed/],
};

for (const [what, [changes, message]] of Object.entries(REFUSED)) {
  test(`${what} is refused`, () => {
    const { status, log } = check(changes);
    assert.equal(status, 1, log);
    assert.match(log, new RegExp(`::error::.*${message.source}`));
  });
}
