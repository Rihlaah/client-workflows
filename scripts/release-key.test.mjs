// Runs release-key.mjs with a real keytool and a keystore that is made for this run and thrown away.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { keyProperties } from "./release-key.mjs";

const SCRIPT = fileURLToPath(new URL("release-key.mjs", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "release-key-"));
const PASSWORD = "throwaway-password";
let secrets;

before(() => {
  const keystore = join(folder, "test.keystore");
  execFileSync("keytool", [
    ...["-genkeypair", "-keystore", keystore, "-storepass", PASSWORD, "-keypass", PASSWORD, "-alias", "upload"],
    ...["-keyalg", "RSA", "-keysize", "2048", "-validity", "1", "-dname", "CN=test"],
  ], { stdio: "ignore" });
  secrets = {
    ANDROID_KEYSTORE_BASE64: readFileSync(keystore).toString("base64"),
    ANDROID_KEYSTORE_PASSWORD: PASSWORD,
    ANDROID_KEY_ALIAS: "upload",
    ANDROID_KEY_PASSWORD: PASSWORD,
  };
});

after(() => rmSync(folder, { recursive: true }));

/** Runs the script in an empty checkout of an app. */
function write(changes = {}) {
  const app = mkdtempSync(join(folder, "app-"));
  mkdirSync(join(app, "android", "app"), { recursive: true });
  const env = { ...process.env, ...secrets, ...changes };
  const result = spawnSync(process.execPath, [SCRIPT], { cwd: app, env, encoding: "utf8" });
  return { app, status: result.status, log: result.stdout + result.stderr };
}

test("the keystore and the four lines Gradle reads are written, for the owner only", () => {
  const { app, status, log } = write();
  assert.equal(status, 0, log);
  const keystore = join(app, "android", "app", "release.keystore");
  const properties = join(app, "android", "key.properties");
  assert.equal(readFileSync(keystore).toString("base64"), secrets.ANDROID_KEYSTORE_BASE64);
  assert.equal(
    readFileSync(properties, "utf8"),
    `storePassword=${PASSWORD}\nkeyPassword=${PASSWORD}\nkeyAlias=upload\nstoreFile=release.keystore\n`,
  );
  for (const file of [keystore, properties]) assert.equal(statSync(file).mode & 0o077, 0, file);
  assert.doesNotMatch(log, new RegExp(PASSWORD));
});

test("an alias that is not in the keystore stops the build, without printing it", () => {
  const { status, log } = write({ ANDROID_KEY_ALIAS: "private-alias" });
  assert.equal(status, 1);
  assert.match(log, /::error::.*no alias ANDROID_KEY_ALIAS/);
  assert.doesNotMatch(log, /private-alias/);
});

test("a wrong password or a broken keystore stops the build, without printing the password", () => {
  for (const changes of [{ ANDROID_KEYSTORE_PASSWORD: "private-guess" }, { ANDROID_KEYSTORE_BASE64: "bm9uZQ==" }]) {
    const { status, log } = write(changes);
    assert.equal(status, 1);
    assert.match(log, /::error::.*ANDROID_KEYSTORE_PASSWORD/);
    assert.doesNotMatch(log, /private-guess|throwaway/);
  }
});

test("a value is escaped so that Gradle reads back what the secret holds", () => {
  const values = { ANDROID_KEYSTORE_PASSWORD: " a\\b=c:d#e", ANDROID_KEY_PASSWORD: "é\t\n€" };
  assert.deepEqual(keyProperties({ ...values, ANDROID_KEY_ALIAS: "upload" }).split("\n"), [
    "storePassword=\\ a\\\\b=c:d#e",
    "keyPassword=\\u00e9\\u0009\\u000a\\u20ac",
    "keyAlias=upload",
    "storeFile=release.keystore",
    "",
  ]);
});
