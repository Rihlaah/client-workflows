import assert from "node:assert/strict";
import { test } from "node:test";

import { checkGoogleServices } from "./firebase-file.mjs";

const file = (...names) =>
  JSON.stringify({ client: names.map((name) => ({ client_info: { android_client_info: { package_name: name } } })) });

test("the file of the app passes, also next to other apps", () => {
  checkGoogleServices(file("nl.example.other", "nl.example.app.dev"), "nl.example.app.dev");
});

test("the file of another app is refused", () => {
  assert.throws(() => checkGoogleServices(file("nl.example.app"), "nl.example.app.dev"), /nl\.example\.app\.dev/);
});

test("something that is no such file is refused without quoting it", () => {
  for (const text of ["{}", "not-json-private-value"]) {
    assert.throws(
      () => checkGoogleServices(text, "nl.example.app"),
      (error) => /Firebase file/.test(error.message) && !error.message.includes("private"),
    );
  }
});
