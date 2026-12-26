// Makes the checkout of the app build with exactly the packages of its pin file, whatever pubspec.lock holds.
// Run in the folder of the app, before `flutter pub get`. PIN_FILE names the file.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const PACKAGES = ["rihlaah_core", "rihlaah_data", "rihlaah_ui"];
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** The version in the pin file. The text ends up in pubspec.yaml, so nothing but a version is accepted. */
export function versionOf(json, file) {
  const { version } = JSON.parse(json);
  if (typeof version !== "string" || !VERSION.test(version)) {
    throw new Error(`${file} holds no version like 3.1.0-dev.5`);
  }
  return version;
}

/** `pubspec` with the constraint of every package replaced by `version` alone. */
export function pinned(pubspec, version) {
  return PACKAGES.reduce((text, name) => {
    const line = new RegExp(`^(  ${name}: \\{hosted: https://pub\\.rihlaah\\.com, version: )[^},]+\\}$`, "m");
    if (!line.test(text)) throw new Error(`pubspec.yaml has no line for ${name} from the registry`);
    return text.replace(line, `$1${version}}`);
  }, pubspec);
}

async function main(file) {
  const version = versionOf(await readFile(file, "utf8"), file);
  await writeFile("pubspec.yaml", pinned(await readFile("pubspec.yaml", "utf8"), version));
  console.log(`Building with the packages ${version}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main(process.env.PIN_FILE || "packages.develop.json");
}
