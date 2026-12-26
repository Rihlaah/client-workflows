import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";

import { getPackages, readToken } from "./read-token.mjs";

// A fake for both servers: GitHub's identity endpoint and the registry.
let server, address, seen, answers;

before(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/identity") {
      seen.identities.push({ audience: url.searchParams.get("audience"), auth: request.headers.authorization });
      return response.end(JSON.stringify({ value: `identity-${seen.identities.length}` }));
    }
    seen.reads.push({ method: request.method, path: url.pathname, auth: request.headers.authorization });
    const { status, body = {}, headers = {} } = answers.shift();
    response.writeHead(status, headers).end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const GRANT = { status: 200, body: { token: "rpub_fake", expires_at: "later" } };

beforeEach(() => {
  seen = { identities: [], reads: [], lines: [], waits: [], commands: [] };
  answers = [GRANT];
});

function tools(env = {}, failing = "") {
  return {
    env: { ACTIONS_ID_TOKEN_REQUEST_URL: `${address}/identity`, ACTIONS_ID_TOKEN_REQUEST_TOKEN: "asking", ...env },
    fetch,
    registry: address,
    sleep: async (seconds) => seen.waits.push(seconds),
    print: (line) => seen.lines.push(line),
    run: (command, args, childEnv) => {
      seen.commands.push({ line: [command, ...args].join(" "), env: childEnv });
      return command === failing ? 1 : 0;
    },
  };
}

test("the identity is made for the registry and exchanged for a token, both masked", async () => {
  assert.equal(await readToken(tools()), "rpub_fake");
  assert.deepEqual(seen.identities, [{ audience: "https://pub.rihlaah.com", auth: "Bearer asking" }]);
  assert.deepEqual(seen.reads, [{ method: "POST", path: "/api/oidc/read", auth: "Bearer identity-1" }]);
  assert.deepEqual(seen.lines, ["::add-mask::identity-1", "::add-mask::rpub_fake"]);
});

test("a job without id-token: write gets a clear message", async () => {
  await assert.rejects(readToken(tools({ ACTIONS_ID_TOKEN_REQUEST_URL: "" })), /id-token: write/);
});

test("a refusal is not retried and its body is not printed", async () => {
  answers = [{ status: 403, body: { token: "not-for-the-log" } }];
  await assert.rejects(readToken(tools()), (error) => {
    assert.match(error.message, /no read token: 403/);
    assert.doesNotMatch(error.message, /not-for-the-log/);
    return true;
  });
  assert.equal(seen.reads.length, 1);
});

test("an outage is retried with a new identity every time", async () => {
  answers = [{ status: 503 }, { status: 429, headers: { "Retry-After": "7" } }, GRANT];
  await readToken(tools());
  assert.deepEqual(seen.reads.map((read) => read.auth), ["Bearer identity-1", "Bearer identity-2", "Bearer identity-3"]);
  assert.deepEqual(seen.waits, [2, 7]);
});

test("after three retries the last answer counts", async () => {
  answers = [500, 502, 503, 504].map((status) => ({ status }));
  await assert.rejects(readToken(tools()), /504/);
});

test("a value that could write a log command is refused", async () => {
  answers = [{ status: 200, body: { token: "x\n::set-env::y" } }];
  await assert.rejects(readToken(tools()), /not a token/);
  assert.deepEqual(seen.lines, ["::add-mask::identity-1"]);
});

test("the token reaches pub through the environment only, and is forgotten afterwards", async () => {
  await getPackages(tools());
  assert.deepEqual(
    seen.commands.map((command) => command.line),
    [`dart pub token add ${address} --env-var PUB_TOKEN`, "flutter pub get", `dart pub token remove ${address}`],
  );
  const [, pubGet] = seen.commands;
  assert.equal(pubGet.env.PUB_TOKEN, "rpub_fake");
  assert.equal(pubGet.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, undefined);
  assert.equal(pubGet.env.ACTIONS_ID_TOKEN_REQUEST_URL, undefined);
});

test("a failing pub get fails the step and still forgets the token", async () => {
  await assert.rejects(getPackages(tools({}, "flutter")), /flutter pub get failed/);
  assert.match(seen.commands.at(-1).line, /token remove/);
});
