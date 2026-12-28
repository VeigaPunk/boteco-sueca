# Release

`boteco-sueca.apk` is the signed APK of the version in `android/app/build.gradle.kts`, built with `tools/build-apk.sh`.
The workflow "Publicar release" (Actions tab, Run workflow) checks its SHA-256 and publishes it as a GitHub release
with `notes.md`, so the link `releases/latest/download/boteco-sueca.apk` always serves the newest one.
