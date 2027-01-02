// Refuses a release APK that is not the app being built, can be debugged, or is not signed with the release key.
// Run in the folder of the app, after release-key.mjs.
//   node release-apk.mjs <path of the APK>
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import { KEYSTORE } from "./release-key.mjs";

/** The tool of the newest build tools that have it. */
function buildTool(androidHome, name) {
  const folder = join(androidHome, "build-tools");
  const newestFirst = readdirSync(folder).sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  const found = newestFirst.map((version) => join(folder, version, name)).find((path) => existsSync(path));
  if (!found) throw new Error(`no ${name} in ${folder}`);
  return found;
}

/** What a tool prints. The error names the tool only: the arguments hold the alias of the key. */
function output(command, ...args) {
  try {
    return execFileSync(command, args, { maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] });
  } catch {
    throw new Error(`${basename(command)} failed`);
  }
}

function releaseCertificate(env) {
  const key = ["-keystore", KEYSTORE, "-storepass:env", "ANDROID_KEYSTORE_PASSWORD", "-alias", env.ANDROID_KEY_ALIAS];
  return createHash("sha256").update(output("keytool", "-exportcert", ...key)).digest("hex");
}

function checkReleaseApk(apk, env) {
  const aapt2 = buildTool(env.ANDROID_HOME, "aapt2");
  const built = output(aapt2, "dump", "packagename", apk).toString().trim();
  if (built !== env.APPLICATION_ID) throw new Error(`the APK is ${built}, not ${env.APPLICATION_ID}`);
  if (/^application-debuggable/m.test(output(aapt2, "dump", "badging", apk).toString())) {
    throw new Error("the APK is debuggable: it is not a release build");
  }
  const apksigner = buildTool(env.ANDROID_HOME, "apksigner");
  const certificates = output(apksigner, "verify", "--print-certs", apk).toString();
  console.log(certificates);
  const expected = releaseCertificate(env);
  if (!certificates.includes(`certificate SHA-256 digest: ${expected}`)) {
    throw new Error(`the APK is not signed with the release key of ANDROID_KEYSTORE_BASE64 (${expected})`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    checkReleaseApk(process.argv[2], process.env);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
