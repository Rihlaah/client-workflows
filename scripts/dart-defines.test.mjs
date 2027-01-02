import assert from "node:assert/strict";
import { test } from "node:test";

import { dartDefines } from "./dart-defines.mjs";

test("items separated by spaces or new lines each become one argument", () => {
  assert.deepEqual(dartDefines("ROOM_SCAN_ENABLED=true  A1=x.y\n\n\tURL=https://a.invalid:8/b@c+d-e_f\r\nEMPTY=\n"), [
    "--dart-define=ROOM_SCAN_ENABLED=true",
    "--dart-define=A1=x.y",
    "--dart-define=URL=https://a.invalid:8/b@c+d-e_f",
    "--dart-define=EMPTY=",
  ]);
});

test("no input gives no argument", () => {
  for (const text of [undefined, "", "  \n "]) assert.deepEqual(dartDefines(text), []);
});

test("anything but NAME=value is refused, without quoting it", () => {
  const bad = ["LONELY", "name=x", "1A=x", "A-B=x", "=x", "A=x;ls", "A=$(ls)", "A=`ls`", "A='x'", 'A="x"', "A=a=b"];
  for (const item of [...bad, "A=x,y", "A=*", "A=\\n", "--release"]) {
    assert.throws(
      () => dartDefines(`OK=1 ${item}`),
      (error) => /^dart-defines: item 2 /.test(error.message) && !error.message.includes(item),
      item,
    );
  }
});

const SET_BY_THE_WORKFLOW = [
  ...["APP_ENV", "SUPABASE_URL", "SUPABASE_ANON_KEY", "BUILD_SHA", "RELEASE_LABEL", "IOS_PUSH"],
  ...["POSTHOG_API_KEY", "SENTRY_DSN"],
];

test("a name the workflow sets itself is refused by name", () => {
  for (const name of SET_BY_THE_WORKFLOW) {
    assert.throws(() => dartDefines(`${name}=x`), new RegExp(`sets ${name} itself`));
  }
});
