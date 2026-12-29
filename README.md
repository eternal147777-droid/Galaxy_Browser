# GalaxyPiB Android Companion

Standalone Android companion app for use alongside Kiwi Browser on:
https://galaxy.mobstudio.ru/web/

## Goal
- Preserve the original GalaxyPiB JavaScript source unchanged.
- Provide the original-style GalaxyPiB floating control panel in a separate Android APK.
- Launch or return to Kiwi Browser and keep the companion panel available as an Android overlay.

## Technical boundary
A standalone Android app cannot directly access or execute JavaScript inside another app's browser tab. The APK-to-Kiwi command channel must be designed and tested before claiming that Start/Stop/settings control the page. No browser extension is part of this project.

## Source
The original `galaxypib(5).js` must be included byte-for-byte as an app asset after its owner-provided file is added to this repository. Do not modify its game logic or license checks.

## Security
Do not commit license keys, passwords, signing keys, or other secrets.
