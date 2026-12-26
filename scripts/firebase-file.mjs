// Refuses a google-services.json that is not of the app being built. APPLICATION_ID names the app.
//   node firebase-file.mjs <path of google-services.json>
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

function packageNames(text) {
  try {
    return JSON.parse(text).client.map((client) => client.client_info?.android_client_info?.package_name);
  } catch {
    // The reason of a parser quotes the file, which comes from a secret.
    return [];
  }
}

export function checkGoogleServices(text, applicationId) {
  if (!packageNames(text).includes(applicationId)) {
    throw new Error(`GOOGLE_SERVICES_JSON is not the Firebase file of ${applicationId}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    checkGoogleServices(await readFile(process.argv[2], "utf8"), process.env.APPLICATION_ID);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
