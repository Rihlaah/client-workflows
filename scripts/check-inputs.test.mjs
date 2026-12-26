import assert from "node:assert/strict";
import { test } from "node:test";

import { checkInputs } from "./check-inputs.mjs";

const GOOD = {
  APP_FLAVOR: "dev",
  APPLICATION_ID: "nl.example.app.dev",
  IOS_BUNDLE_ID: "nl.example.app.dev",
  FILE_PREFIX: "example-develop",
  PIN_FILE: "packages.develop.json",
};

test("usual values pass", () => {
  checkInputs(Object.keys(GOOD), GOOD);
  checkInputs(["PIN_FILE"], { PIN_FILE: "pins/packages.staging.json" });
});

const BAD = {
  APP_FLAVOR: ["", "Dev", "dev;ls", "../x"],
  APPLICATION_ID: ["", "example", "nl.example app"],
  IOS_BUNDLE_ID: ["", "nl.example.app</string>"],
  FILE_PREFIX: ["", "a/b", "-x", "a b"],
  PIN_FILE: ["", "/etc/passwd", "../packages.json", "packages.yaml"],
};

for (const [name, values] of Object.entries(BAD)) {
  test(`a wrong ${name} is refused by name`, () => {
    for (const value of values) {
      assert.throws(() => checkInputs([name], { [name]: value }), new RegExp(name), value);
    }
  });
}
