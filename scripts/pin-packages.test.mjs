import assert from "node:assert/strict";
import { test } from "node:test";

import { pinned, versionOf } from "./pin-packages.mjs";

const line = (name) => `  ${name}: {hosted: https://pub.rihlaah.com, version: ^3.0.0}`;
const PUBSPEC = [
  "name: example_app",
  "dependencies:",
  "  intl: ^0.20.2",
  line("rihlaah_core"),
  line("rihlaah_data"),
  line("rihlaah_ui"),
  "",
].join("\n");

test("all three packages get the version, and nothing else changes", () => {
  const after = pinned(PUBSPEC, "3.1.0-dev.42");
  assert.equal(after.match(/version: 3\.1\.0-dev\.42\}/g).length, 3);
  const others = (text) => text.split("\n").filter((row) => !row.startsWith("  rihlaah_"));
  assert.deepEqual(others(after), others(PUBSPEC));
});

test("the pin file gives its version", () => {
  assert.equal(versionOf('{"version":"3.1.0-dev.5"}', "packages.develop.json"), "3.1.0-dev.5");
});

test("anything but one exact version is refused, naming the pin file", () => {
  for (const version of ["^3.1.0", "any", "", "3.1", '3.1.0}\nevil: {path: "/"', undefined, 3]) {
    assert.throws(() => versionOf(JSON.stringify({ version }), "pins.json"), /pins\.json holds no version/);
  }
});

test("a package that does not come from the registry stops the build", () => {
  const pubspec = PUBSPEC.replace(line("rihlaah_ui"), "  rihlaah_ui: {path: ../ui}");
  assert.throws(() => pinned(pubspec, "3.1.0"), /no line for rihlaah_ui/);
});
