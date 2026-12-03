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

The Qwen 3.5 model catalog and device-local GGUF download manager are connected to `llama.rn` for on-device, offline free-form chat. The selected model path is stored locally and a saved model is loaded when the app opens.

`llama.rn` is a native C++ module and is not included in stock Expo Go. The app detects that case without crashing, keeps local commands available, and asks the user to load a model from the Models tab. A native application build is required for inference.

The reference GGUF files are published under `ggml-org` on Hugging Face. Confirm model terms and device storage before downloading large files.
