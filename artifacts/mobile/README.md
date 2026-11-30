# JARVIS Mobile

Offline-first React Native assistant scaffold for Expo.

## Local capabilities

- Native conversations, notes, alarms, reminders, and model preferences persist in SQLite.
- Browser preview uses local AsyncStorage because Expo SQLite on web requires additional cross-origin isolation headers.
- Device RAM, supported CPU architectures, and free storage drive the conservative Qwen 3.5 model recommendation.
- Local notifications are requested only when a reminder or alarm is created.
- App launching is limited to known app links, system app settings, and HTTPS URLs.
- Whisper.cpp and Piper can be connected through the small contracts in `services/voice/adapters.ts`.

## Native model runtime boundary

The model catalog and device-local GGUF download manager are implemented. The assistant's intent commands work without a model or network. General free-form generation requires a `llama.rn` adapter attached through `services/models/runtime.ts`.

`llama.rn` is a native C++ module and is not included in stock Expo Go. This project keeps its preview compatible with Expo Go instead of silently loading a missing native module. Consequently, downloading a GGUF in the current preview does not enable free-form generation; a supported native application build and the adapter are still required.

The reference GGUF files are published under `ggml-org` on Hugging Face. Confirm model terms and device storage before downloading large files.
