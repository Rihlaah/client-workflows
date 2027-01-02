import assert from "node:assert/strict";
import { test } from "node:test";

import { checkInputs } from "./check-inputs.mjs";

const GOOD = {
  APP_FLAVOR: "dev",
  APPLICATION_ID: "nl.example.app.dev",
  IOS_BUNDLE_ID: "nl.example.app.dev",
  FILE_PREFIX: "example-develop",
  PIN_FILE: "packages.develop.json",
  RELEASE_LABEL: "1.2.0-dev.4",
  BUILD_MODE: "debug",
};

test("usual values pass", () => {
  checkInputs(Object.keys(GOOD), GOOD);
  checkInputs(["PIN_FILE"], { PIN_FILE: "pins/packages.staging.json" });
  checkInputs(["BUILD_MODE"], { BUILD_MODE: "release" });
  for (const label of ["", "1.2.0", "1.2.0-rc.12"]) checkInputs(["RELEASE_LABEL"], { RELEASE_LABEL: label });
});

const BAD = {
  APP_FLAVOR: ["", "Dev", "dev;ls", "../x"],
  APPLICATION_ID: ["", "example", "nl.example app"],
  IOS_BUNDLE_ID: ["", "nl.example.app</string>"],
  FILE_PREFIX: ["", "a/b", "-x", "a b"],
  PIN_FILE: ["", "/etc/passwd", "../packages.json", "packages.yaml"],
  RELEASE_LABEL: ["1.2", "1.2.0-dev", "1.2.0-dev.0", "1.2.0-beta.1", "v1.2.0", "1.2.0;ls", "1.2.0\n"],
  BUILD_MODE: ["", "Release", "profile", "debug;ls", "release\n"],
};

for (const [name, values] of Object.entries(BAD)) {
  test(`a wrong ${name} is refused by name`, () => {
    for (const value of values) {
      assert.throws(() => checkInputs([name], { [name]: value }), new RegExp(name), value);
    }
  });
}
