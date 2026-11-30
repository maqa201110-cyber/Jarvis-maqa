export interface SpeechToTextAdapter {
  transcribe(audioFileUri: string): Promise<string>;
}

export interface TextToSpeechAdapter {
  speak(text: string): Promise<void>;
  stop(): Promise<void>;
}

export interface VoicePipeline {
  speechToText: SpeechToTextAdapter | null;
  textToSpeech: TextToSpeechAdapter | null;
}

/**
 * Attach whisper.cpp and Piper adapters here when their native runtimes are
 * available. Keeping these contracts separate avoids tying chat storage or UI
 * to a particular speech engine.
 */
export const voicePipeline: VoicePipeline = {
  speechToText: null,
  textToSpeech: null,
};
