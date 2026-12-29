import assert from "node:assert/strict";
import { test } from "node:test";

import { buildInfo, buildName } from "./build-name.mjs";

const PUBSPEC = "name: example_app\nversion: 1.2.3+4\n";

test("the name holds the prefix, version without build number, commit count and short commit", () => {
  assert.equal(buildName(PUBSPEC, "example-develop", "57", "abc1234"), "example-develop-1.2.3-b57-abc1234");
});

test("a release label takes the place of the version of the pubspec", () => {
  assert.equal(
    buildName(PUBSPEC, "example-develop", "57", "abc1234", "1.3.0-dev.4"),
    "example-develop-1.3.0-dev.4-b57-abc1234",
  );
  assert.equal(buildName(PUBSPEC, "example", "57", "abc1234", ""), "example-1.2.3-b57-abc1234");
});

test("the build info holds the installed version and the release label", () => {
  const info = JSON.parse(buildInfo(PUBSPEC, "57", { RELEASE_LABEL: "1.3.0-rc.2" }));
  assert.equal(info.build_name, "1.3.0");
  assert.equal(info.release_label, "1.3.0-rc.2");
});

test("a pubspec without a usable version is refused", () => {
  for (const pubspec of ["name: x\n", "version: latest\n", "version: 1.2.3/../x\n"]) {
    assert.throws(() => buildName(pubspec, "example", "1", "abc1234"), /version/);
  }
});

test("the build info names what was built", () => {
  const env = { APP_FLAVOR: "dev", IOS_BUNDLE_ID: "nl.example.app.dev", GITHUB_SHA: "abc", GITHUB_RUN_ID: "9" };
  assert.deepEqual(JSON.parse(buildInfo(PUBSPEC, "57", env)), {
    flavor: "dev",
    bundle_id: "nl.example.app.dev",
    build_name: "1.2.3",
    build_number: "57",
    commit: "abc",
    run: "9",
  });
});
