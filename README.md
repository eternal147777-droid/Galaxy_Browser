# GalaxyPiB for Kiwi Browser

Android companion + Kiwi extension for https://galaxy.mobstudio.ru/web/.

## Project layout
- `kiwi-extension/manifest.json` — Chromium extension metadata.
- `kiwi-extension/content.js` — injects the original GalaxyPiB script into the page at document start.
- `kiwi-extension/galaxypib.js` — reserved for the exact, unmodified source file supplied by the project owner.
- `android-companion/` — Android companion app (planned; overlay-to-extension bridge must be validated on the target Kiwi build).

## Important
The original script is intentionally not rewritten. Add the exact `galaxypib(5).js` source as `kiwi-extension/galaxypib.js` before testing. The extension cannot control another app's JavaScript console directly. The injected script runs in the game page; Android overlay controls require a separately validated communication mechanism.

Target: `https://galaxy.mobstudio.ru/web/*`.

Do not commit license keys, passwords, signing keys, or other secrets.
