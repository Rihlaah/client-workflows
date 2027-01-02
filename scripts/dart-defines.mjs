// Prints one `--dart-define=NAME=value` per line for the `dart-defines` input of a build, and refuses anything
// unexpected. DART_DEFINES holds the input: NAME=value items separated by spaces or new lines. None is a secret.
import { pathToFileURL } from "node:url";

const ITEM = /^([A-Z][A-Z0-9_]*)=[A-Za-z0-9._:/@+-]*$/;
// A second value for one of these would silently take the place of the first.
const SET_BY_THE_WORKFLOW = [
  ...["APP_ENV", "SUPABASE_URL", "SUPABASE_ANON_KEY", "BUILD_SHA", "RELEASE_LABEL", "IOS_PUSH"],
  ...["POSTHOG_API_KEY", "SENTRY_DSN"],
];

export function dartDefines(text = "") {
  return text.split(/\s+/).filter(Boolean).map((item, index) => {
    const name = ITEM.exec(item)?.[1];
    // The item is not quoted: it may be a value that somebody meant to keep out of the log.
    if (!name) throw new Error(`dart-defines: item ${index + 1} is not NAME=value with the allowed characters`);
    if (SET_BY_THE_WORKFLOW.includes(name)) throw new Error(`dart-defines: the workflow sets ${name} itself`);
    return `--dart-define=${item}`;
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    for (const argument of dartDefines(process.env.DART_DEFINES)) console.log(argument);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
