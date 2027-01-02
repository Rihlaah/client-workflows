// The inputs end up in paths and file names. Refuses anything unexpected before a slow step.
//   node check-inputs.mjs APP_FLAVOR PIN_FILE ...    (names of environment variables)
import { pathToFileURL } from "node:url";

const APP_ID = /^[A-Za-z][\w-]*(\.[A-Za-z0-9_-]+)+$/;
const SHAPES = {
  APP_FLAVOR: /^[a-z][a-z0-9]*$/,
  APPLICATION_ID: APP_ID,
  IOS_BUNDLE_ID: APP_ID,
  FILE_PREFIX: /^[a-z0-9][a-z0-9-]*$/,
  // Optional. The app shows no other shape, and the archive refuses another file name.
  RELEASE_LABEL: /^$|^\d+\.\d+\.\d+(-(dev|rc)\.[1-9]\d*)?$/,
  BUILD_MODE: /^(debug|release)$/,
  PIN_FILE: /^(?!\/)(?!.*\.\.)[\w./-]+\.json$/,
};

export function checkInputs(names, env) {
  for (const name of names) {
    if (!SHAPES[name].test(env[name] ?? "")) throw new Error(`the input behind ${name} is missing or not allowed`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    checkInputs(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
