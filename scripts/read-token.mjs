// Gets the private packages with a short-lived read token, made from the identity GitHub gives this job.
// Run in the folder of the app, instead of `flutter pub get`. The job needs `id-token: write`.
//
// The exchange. This file is the only place that knows its shape:
//   POST https://pub.rihlaah.com/api/oidc/read
//   Authorization: Bearer <GitHub identity token, audience https://pub.rihlaah.com>, no body
//   200 {"token": "...", "expires_at": "..."}
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const REGISTRY = "https://pub.rihlaah.com";
const RETRIES = 3;
const LONGEST_WAIT_SECONDS = 600;
const TOKEN = /^[\w.~+/=-]+$/;

/** Keeps a token out of the log of the job. */
function masked(token, { print }) {
  if (typeof token !== "string" || !TOKEN.test(token)) throw new Error("got something that is not a token");
  print(`::add-mask::${token}`);
  return token;
}

/** A new identity token of this job for the registry. It works once. */
async function requestIdentity(tools) {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: address, ACTIONS_ID_TOKEN_REQUEST_TOKEN: secret } = tools.env;
  if (!address || !secret) throw new Error("this job may not ask for an identity: it needs `id-token: write`");
  const url = new URL(address);
  url.searchParams.set("audience", REGISTRY);
  const headers = { Authorization: `Bearer ${secret}` };
  const response = await tools.fetch(url, { headers, redirect: "error" });
  if (!response.ok) throw new Error(`GitHub gave no identity token: ${response.status}`);
  return masked((await response.json()).value, tools);
}

/** How long the server wants us to wait, else 2, 4 and 8 seconds. */
function secondsToWait(response, attempt) {
  const asked = Number(response.headers.get("retry-after") ?? NaN);
  return Number.isFinite(asked) && asked >= 0 ? asked : 2 ** attempt;
}

/** The first answer that is not a 429 or a 5xx, or the last one. Every attempt carries a new identity. */
async function exchange(tools) {
  for (let attempt = 1; ; attempt++) {
    const headers = { Authorization: `Bearer ${await requestIdentity(tools)}` };
    const url = `${tools.registry ?? REGISTRY}/api/oidc/read`;
    const response = await tools.fetch(url, { method: "POST", headers, redirect: "error" });
    const isTemporary = response.status === 429 || response.status >= 500;
    const seconds = secondsToWait(response, attempt);
    if (!isTemporary || attempt > RETRIES || seconds > LONGEST_WAIT_SECONDS) return response;
    tools.print(`answer ${response.status}, trying again in ${seconds} s`);
    await tools.sleep(seconds);
  }
}

export async function readToken(tools) {
  const response = await exchange(tools);
  if (!response.ok) {
    throw new Error(
      `the registry gave no read token: ${response.status}. It answers only a repository that may read, ` +
        "on a GitHub-hosted runner, for push, pull_request or workflow_dispatch",
    );
  }
  return masked((await response.json()).token, tools);
}

/** `flutter pub get` with the token in its environment. pub keeps the name of the variable, never the token. */
export async function getPackages(tools) {
  const registry = tools.registry ?? REGISTRY;
  const env = { ...tools.env, PUB_TOKEN: await readToken(tools) };
  // Fetching packages needs no further identity.
  delete env.ACTIONS_ID_TOKEN_REQUEST_URL;
  delete env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  const run = (command, ...args) => {
    if (tools.run(command, args, env) !== 0) throw new Error(`${command} ${args.join(" ")} failed`);
  };
  run("dart", "pub", "token", "add", registry, "--env-var", "PUB_TOKEN");
  try {
    run("flutter", "pub", "get");
  } finally {
    run("dart", "pub", "token", "remove", registry);
  }
}

const systemTools = {
  env: process.env,
  fetch: (...args) => fetch(...args),
  sleep: (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
  print: (line) => console.log(line),
  run: (command, args, env) => spawnSync(command, args, { env, stdio: "inherit" }).status,
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await getPackages(systemTools);
  } catch (error) {
    // `fetch` hides the reason of a connection that failed in `cause`.
    const reason = error.cause?.code ?? error.cause?.message;
    console.error(`::error::${error.message}${reason ? `: ${reason}` : ""}`);
    process.exitCode = 1;
  }
}
