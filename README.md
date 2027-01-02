# client-workflows

Shared GitHub Actions workflows that check and build a Flutter client app, so that an app repository does not carry its
own copy of the pipeline.

This repository is public. **Nothing private belongs in it**: no secret, no key or signing file, no source of the
private packages, no setting of one app. Everything about an app comes in as an input or a secret of the caller.

## What there is

| Workflow | What it does | Runner |
|---|---|---|
| `check.yml` | format check, `flutter analyze`, `flutter test`, `node --test` for the app's scripts; optionally an unsigned iPhone compile | Ubuntu (compile: macOS) |
| `build-android.yml` | APK of one flavor: debug, signed with a fixed debug key, or [release](#release-build) | Ubuntu |
| `build-ios.yml` | signed ad hoc IPA of one flavor, with its dSYMs | macOS |

**Publishing is not in here.** The app repository downloads the artifact and uploads it from its own workflow file: the
archive refuses uploads from a shared workflow.

Nothing is uploaded to a store: there is no app bundle and no App Store export. An Android
[release build](#release-build) is an APK to install directly, and the iPhone build is ad hoc.

## What the app repository needs

- Its `pubspec.yaml` takes `rihlaah_core`, `rihlaah_data` and `rihlaah_ui`, each on one line:
  `rihlaah_data: {hosted: https://pub.rihlaah.com, version: ^3.0.0}`.
- A pin file, by default `packages.develop.json`: `{"version": "3.1.0-dev.5"}`. Every workflow builds with exactly that
  version and commits nothing.
- To be listed at the package registry as a repository that may read. There is no registry secret: each job asks for a
  token that lives 20 minutes, with the identity GitHub gives the job.
- GitHub-hosted runners. The registry refuses others.
- The flavor in `android/` and `ios/`. The two Firebase files are written from secrets; do not commit them.
- A private repository. The artifacts of a build hold private code.
- If the organisation limits which actions may run: allow this repository, `actions/*` and `subosito/flutter-action`.

## Secrets

Pass each one by name under `secrets:`. `secrets: inherit` does not cross organisations. A secret of the GitHub
environment named in `environment` wins over one with the same name in the repository, but it still has to be listed.

| Secret | Android | iOS | What |
|---|---|---|---|
| `SUPABASE_URL` | yes | yes | backend of the build |
| `SUPABASE_ANON_KEY` | yes | yes | its anonymous key |
| `GOOGLE_SERVICES_JSON` | yes | | `google-services.json` of the application id |
| `ANDROID_DEBUG_KEYSTORE_BASE64` | debug | | the fixed debug key |
| `ANDROID_KEYSTORE_BASE64` | release | | keystore with the release key of the app |
| `ANDROID_KEYSTORE_PASSWORD` | release | | its password |
| `ANDROID_KEY_ALIAS` | release | | alias of the release key in it |
| `ANDROID_KEY_PASSWORD` | release | | password of that key |
| `GOOGLE_SERVICE_INFO_PLIST` | | yes | `GoogleService-Info.plist` of the bundle id |
| `IOS_P12_BASE64` | | yes | Apple Distribution certificate |
| `IOS_P12_PASSWORD` | | yes | its password |
| `IOS_KEYCHAIN_PASSWORD` | | yes | password of the keychain the job makes |
| `IOS_PROVISIONING_PROFILE_BASE64` | | yes | ad hoc profile |
| `IOS_PROVISIONING_PROFILE_NAME` | | yes | its name |
| `IOS_TEAM_ID` | | yes | Apple team |
| `POSTHOG_API_KEY` | optional | optional | analytics key, given to the app as a `--dart-define` when set |
| `SENTRY_DSN` | optional | optional | crash report address, given to the app the same way |

`check.yml` takes no secrets.

## Inputs and outputs

| Input | check | Android | iOS | Default |
|---|---|---|---|---|
| `flutter-version` | required | required | required | |
| `flavor` | for the compile | required | required | |
| `application-id` | | required | | |
| `bundle-id` | | | required | |
| `file-prefix` (start of the artifact and file names) | | required | required | |
| `environment` (holds the signing secrets) | | required | required | |
| `pin-file` | yes | yes | yes | `packages.develop.json` |
| `release-label` (version of the build: `1.2.0-dev.4`, `1.2.0-rc.1` or `1.2.0`) | | yes | yes | the version in `pubspec.yaml` |
| `app-env` (`APP_ENV` of the build) | | yes | yes | the flavor |
| `runner` (`runs-on` as JSON) | yes | yes | yes | `"ubuntu-latest"`, iOS `"macos-latest"` |
| `java-version` | | yes | | `17` |
| `build-mode` (`debug` or `release`) | | yes | | `debug` |
| `dart-defines` (see [Extra dart-defines](#extra-dart-defines)) | | yes | yes | none |
| `script-test-folder` | yes | | | `scripts/ci` |
| `ios-compile-check`, `ios-runner` | yes | | | `false`, `"macos-latest"` |

Both builds give `artifact-name` (`<file-prefix>-android` or `-ios`) and `file-name` (the APK or IPA inside it, named
`<file-prefix>-<version>-b<commit count>-<commit>`). With a `release-label` the file carries that label, the installed app
gets its `X.Y.Z` and the app is built with `--dart-define=RELEASE_LABEL`. The iOS artifact also holds the dSYMs, the export options and a
`build-info.json`. Artifacts are kept for 3 days.

`build-android.yml` also gives `symbols-file-name`: the zip with the debug symbols in the artifact of a release build,
empty for a debug build.

## Extra dart-defines

`dart-defines` gives a build more `--dart-define` values, as `NAME=value` separated by spaces or new lines:

```yaml
with:
  dart-defines: |
    ROOM_SCAN_ENABLED=true
    MAP_STYLE=light
```

- **Never a secret**: an input is visible in the log.
- A name holds capitals, digits and `_`, and starts with a capital. A value holds only letters, digits and `._:/@+-`.
- The names the workflow sets itself are refused: `APP_ENV`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `BUILD_SHA`,
  `RELEASE_LABEL`, `IOS_PUSH`, `POSTHOG_API_KEY` and `SENTRY_DSN`.

## Release build

`build-mode: release` makes an obfuscated release APK, signed with the release key of the app:

```yaml
with:
  build-mode: release
  # flavor, application-id, file-prefix, flutter-version and environment as for a debug build
secrets:
  SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
  SUPABASE_ANON_KEY: ${{ secrets.SUPABASE_ANON_KEY }}
  GOOGLE_SERVICES_JSON: ${{ secrets.GOOGLE_SERVICES_JSON }}
  ANDROID_KEYSTORE_BASE64: ${{ secrets.ANDROID_KEYSTORE_BASE64 }}
  ANDROID_KEYSTORE_PASSWORD: ${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
  ANDROID_KEY_ALIAS: ${{ secrets.ANDROID_KEY_ALIAS }}
  ANDROID_KEY_PASSWORD: ${{ secrets.ANDROID_KEY_PASSWORD }}
```

Make the key once and keep the keystore and its passwords somewhere safe: Android refuses an update that is signed
with another key. `ANDROID_KEYSTORE_BASE64` is `base64 -w0 <keystore>`.

**What the app must do.** Before the build the workflow writes `android/app/release.keystore` and
`android/key.properties`:

```properties
# android/key.properties; storeFile is relative to android/app
storePassword=...
keyPassword=...
keyAlias=...
storeFile=release.keystore
```

The `release` signing config of `android/app/build.gradle.kts` reads `rootProject.file("key.properties")`. Keep
`key.properties`, `*.keystore` and `*.jks` out of git. Both files are removed when the APK has been checked, also
when the build fails.

**What is checked.** Before the build: the four secrets are set, the keystore opens with its password and holds the
alias. After it: the APK has the application id, is not debuggable and is signed with the certificate of that alias.
A wrong `ANDROID_KEY_PASSWORD` shows only when Gradle signs.

**Debug symbols.** The artifact holds `<file name without .apk>-symbols.zip`. Only the symbols of that exact build
turn its obfuscated Dart stack traces into names (`flutter symbolize`), and the artifact is gone after 3 days: publish
or store the zip with the APK. The mapping file of R8, for Java and Kotlin code, is not in it.

## A complete caller: `nl.example.app`

The job that calls a workflow must grant `id-token: write`, or the run does not start.

`.github/workflows/ci-pr.yml`, the check of a pull request:

```yaml
name: CI — PR Checks

on:
  pull_request:
    branches: [develop]

permissions:
  contents: read

jobs:
  check:
    permissions:
      contents: read
      id-token: write
    uses: Rihlaah/client-workflows/.github/workflows/check.yml@0000000000000000000000000000000000000000
    with:
      flutter-version: 3.47.9
```

A pull request from a fork gets no identity, so it cannot fetch the packages.

`.github/workflows/ci-develop.yml`, build and publish on `develop`. A push builds Android; the iPhone build is started by
hand, because macOS minutes count ten times.

```yaml
name: CI — Develop

on:
  push:
    branches: [develop]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  check:
    permissions:
      contents: read
      id-token: write
    uses: Rihlaah/client-workflows/.github/workflows/check.yml@0000000000000000000000000000000000000000
    with:
      flutter-version: 3.47.9

  android:
    if: github.event_name == 'push'
    needs: check
    permissions:
      contents: read
      id-token: write
    uses: Rihlaah/client-workflows/.github/workflows/build-android.yml@0000000000000000000000000000000000000000
    with:
      flavor: dev
      application-id: nl.example.app.dev
      file-prefix: example-develop
      flutter-version: 3.47.9
      environment: develop
    secrets:
      SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
      SUPABASE_ANON_KEY: ${{ secrets.SUPABASE_ANON_KEY }}
      GOOGLE_SERVICES_JSON: ${{ secrets.GOOGLE_SERVICES_JSON }}
      ANDROID_DEBUG_KEYSTORE_BASE64: ${{ secrets.ANDROID_DEBUG_KEYSTORE_BASE64 }}

  ios:
    if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/develop'
    needs: check
    permissions:
      contents: read
      id-token: write
    uses: Rihlaah/client-workflows/.github/workflows/build-ios.yml@0000000000000000000000000000000000000000
    with:
      flavor: dev
      bundle-id: nl.example.app.dev
      file-prefix: example-develop
      flutter-version: 3.47.9
      environment: develop
    secrets:
      SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
      SUPABASE_ANON_KEY: ${{ secrets.SUPABASE_ANON_KEY }}
      GOOGLE_SERVICE_INFO_PLIST: ${{ secrets.GOOGLE_SERVICE_INFO_PLIST }}
      IOS_P12_BASE64: ${{ secrets.IOS_P12_BASE64 }}
      IOS_P12_PASSWORD: ${{ secrets.IOS_P12_PASSWORD }}
      IOS_KEYCHAIN_PASSWORD: ${{ secrets.IOS_KEYCHAIN_PASSWORD }}
      IOS_PROVISIONING_PROFILE_BASE64: ${{ secrets.IOS_PROVISIONING_PROFILE_BASE64 }}
      IOS_PROVISIONING_PROFILE_NAME: ${{ secrets.IOS_PROVISIONING_PROFILE_NAME }}
      IOS_TEAM_ID: ${{ secrets.IOS_TEAM_ID }}

  # The publish jobs stay in this file and run no build code. They have an environment of their own, so that the
  # identity of a build job can never upload.
  publish-android:
    needs: android
    if: github.event_name == 'push' && github.ref == 'refs/heads/develop'
    runs-on: ubuntu-latest
    environment: archive-develop
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v5
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: ${{ needs.android.outputs.artifact-name }}
          path: archive-files
      - run: npm ci --prefix scripts/ci --ignore-scripts --no-audit --no-fund
      - name: Publish the APK
        env:
          FILE: ${{ needs.android.outputs.file-name }}
        run: node scripts/ci/publish_to_archive.mjs "archive-files/$FILE" "example/develop/android/$FILE"

  publish-ios:
    needs: ios
    if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/develop'
    runs-on: ubuntu-latest
    environment: archive-develop
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v5
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: ${{ needs.ios.outputs.artifact-name }}
          path: archive-files
      - run: npm ci --prefix scripts/ci --ignore-scripts --no-audit --no-fund
      - name: Publish the files
        run: |
          for file in archive-files/*; do
            node scripts/ci/publish_to_archive.mjs "$file" "example/develop/ios/$(basename "$file")"
          done
```

`scripts/ci/publish_to_archive.mjs` belongs to the app repository. Limit the environment `archive-develop` to the
branch `develop`, and ask the archive to trust that environment before the first run.

An unsigned iPhone compile of a pull request branch, started by hand: call `check.yml` from a `workflow_dispatch`
workflow with `ios-compile-check: true` and the `flavor`.

## Pinning

Call a workflow by the full commit SHA of this repository, never by a branch (the zeros above stand for it):

```yaml
uses: Rihlaah/client-workflows/.github/workflows/check.yml@<40 characters> # 2027-01-01
```

The workflow takes its scripts from that same commit, so one SHA fixes both. Use one SHA for all calls in an app, and
move it in a pull request.

## Working on this repository

```bash
node --test scripts/*.test.mjs
```

Node's own test runner; no dependencies. The tests run `bash`, `keytool`, `zip` and `unzip`. Pin every action to a commit SHA with its version in a comment.
