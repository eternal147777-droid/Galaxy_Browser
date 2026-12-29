# Galaxy Companion

Standalone Android companion app for Kiwi Browser and Galaxy Web.

## Current repository state

- Native Android Gradle project skeleton is in place.
- Main screen can request overlay permission and open the Galaxy Web URL in Kiwi when Kiwi is installed.
- Original `galaxypib(5).js` is stored under `app/src/main/assets/galaxypib.js`; the app does not rewrite its game logic.
- GitHub Actions is configured to build a debug APK and upload it as a workflow artifact.

## Important implementation status

The floating HUD and the APK-to-Kiwi JavaScript command channel are **not implemented yet**. Android apps cannot directly call JavaScript functions inside another app's browser tab. A reliable, user-approved injection and command transport mechanism must be implemented and tested before the panel can control the script. Do not treat the current debug build as a functional companion yet.

The project intentionally does not contain a browser extension.

## Build

Pushes to `main` trigger the **Android debug APK** workflow. The generated APK is published as a GitHub Actions artifact.

## Safety and privacy

Do not commit license keys, passwords, signing keys, or personal account data. The original script contains its own licensing behavior; this project does not bypass or alter it.
