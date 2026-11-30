---
name: Expo SQLite web bundling
description: A platform-specific storage boundary avoids a missing Expo SQLite WASM dependency in this workspace's web bundle.
---

In this Expo SDK 58 workspace, Metro's web resolver fails when `expo-sqlite` is imported from shared application code because its web worker references a WASM module that is not present in the installed package.

**Why:** Native iOS and Android use SQLite successfully, while the web export needs to complete for the Replit browser preview.

**How to apply:** Keep Expo SQLite imports in the native platform storage module and use a browser-safe adapter for web. Recheck the installed package before changing this boundary.
