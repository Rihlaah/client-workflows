// Prints the file name, without extension, of the build of the app in this folder.
// With a folder as argument it also writes <name>.build-info.json there.
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

function versionOf(pubspec) {
  const version = /^version: *(\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?)(\+\d+)? *$/m.exec(pubspec)?.[1];
  if (!version) throw new Error("pubspec.yaml has no version like 1.2.3");
  return version;
}

export function buildName(pubspec, prefix, number, shortCommit, releaseLabel) {
  return `${prefix}-${releaseLabel || versionOf(pubspec)}-b${number}-${shortCommit}`;
}

export function buildInfo(pubspec, number, env) {
  const info = {
    flavor: env.APP_FLAVOR,
    bundle_id: env.IOS_BUNDLE_ID,
    build_name: env.RELEASE_LABEL ? env.RELEASE_LABEL.split("-")[0] : versionOf(pubspec),
    ...(env.RELEASE_LABEL && { release_label: env.RELEASE_LABEL }),
    build_number: number,
    commit: env.GITHUB_SHA,
    run: env.GITHUB_RUN_ID,
  };
  return `${JSON.stringify(info)}\n`;
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

async function main(folder) {
  const pubspec = await readFile("pubspec.yaml", "utf8");
  const number = git("rev-list", "--count", "HEAD");
  const { FILE_PREFIX, RELEASE_LABEL } = process.env;
  const name = buildName(pubspec, FILE_PREFIX, number, git("rev-parse", "--short=7", "HEAD"), RELEASE_LABEL);
  if (folder) await writeFile(`${folder}/${name}.build-info.json`, buildInfo(pubspec, number, process.env));
  console.log(name);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv[2]);
