// Writes the release key of the caller into the checkout of the app, and checks that it holds the alias.
// Run in the folder of the app. The four values come from the environment, so that none is on a command line.
//   node release-key.mjs
import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const KEYSTORE = "android/app/release.keystore";
const KEY_PROPERTIES = "android/key.properties";

/** A value of a Java properties file, which Gradle reads as ISO 8859-1. */
function escaped(value) {
  const hex = (character) => character.charCodeAt(0).toString(16).padStart(4, "0");
  return value
    .replaceAll("\\", "\\\\")
    .replace(/[^\x20-\x7e]/g, (character) => `\\u${hex(character)}`)
    .replace(/^ /, "\\ ");
}

export function keyProperties(env) {
  return [
    `storePassword=${escaped(env.ANDROID_KEYSTORE_PASSWORD)}`,
    `keyPassword=${escaped(env.ANDROID_KEY_PASSWORD)}`,
    `keyAlias=${escaped(env.ANDROID_KEY_ALIAS)}`,
    // Gradle looks for it in android/app.
    "storeFile=release.keystore",
    "",
  ].join("\n");
}

/** Whether keytool can list the keystore. What it prints can name the alias, so it is dropped. */
function lists(env, ...options) {
  const args = ["-list", "-keystore", KEYSTORE, "-storepass:env", "ANDROID_KEYSTORE_PASSWORD", ...options];
  const { error, status } = spawnSync("keytool", args, { env, stdio: "ignore" });
  if (error) throw error;
  return status === 0;
}

async function main(env) {
  const owner = { mode: 0o600 };
  await writeFile(KEYSTORE, Buffer.from(env.ANDROID_KEYSTORE_BASE64, "base64"), owner);
  await writeFile(KEY_PROPERTIES, keyProperties(env), owner);
  if (!lists(env)) {
    throw new Error("ANDROID_KEYSTORE_BASE64 does not open with ANDROID_KEYSTORE_PASSWORD");
  }
  if (!lists(env, "-alias", env.ANDROID_KEY_ALIAS)) {
    throw new Error("the keystore of ANDROID_KEYSTORE_BASE64 has no alias ANDROID_KEY_ALIAS");
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await main(process.env);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
