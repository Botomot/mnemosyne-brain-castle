import {
  LocalLlmModelId,
  LocalSpeechModelId,
} from "../types/brainCastle";

export interface LocalSpeechModelSpec {
  id: LocalSpeechModelId;
  name: string;
  browserHfRepo: string;
  androidWhisperCppFile: string;
  androidWhisperCppUrl: string;
  downloadSizeMb: number;
  estimatedPeakRamMb: number;
  supportsHindi: boolean;
  supportsEnglish: boolean;
  supportsCodeSwitching: boolean;
  recommendedFor: string;
  runtimeNotes: string;
}

export interface LocalLlmModelSpec {
  id: LocalLlmModelId;
  name: string;
  ggufUrl: string;
  downloadSizeMb: number;
  estimatedPeakRamMb: number;
  contextLength: number;
  recommendedFor: string;
  androidRecommendedModel: string;
  androidRecommendedSizeMb: number;
  androidRecommendedRamMb: number;
}

export interface SpeechEngineComparison {
  engine: "whisper.cpp" | "sherpa-onnx";
  hindiSupport: string;
  englishSupport: string;
  codeSwitching: string;
  memoryFootprint: string;
  speedOn6GbAndroid: string;
  recommendedModel: string;
  verdict: string;
}

export const SPEECH_ENGINE_EVALUATION: SpeechEngineComparison[] = [
  {
    engine: "whisper.cpp",
    hindiSupport: "Strong (Multilingual Small / Medium trained on ~12k+ hrs Hindi)",
    englishSupport: "Excellent across Indian & global accents",
    codeSwitching: "Best-in-class for mid-sentence Hindi-English code-switching using Small Q5_1",
    memoryFootprint: "~440–580 MB peak RAM (ggml-small-q5_1, 190 MB disk, mmap enabled)",
    speedOn6GbAndroid: "~0.45×–0.75× real-time on 4–6 ARM64 threads for 15–30s chunks",
    recommendedModel: "ggml-small-q5_1.bin (190 MB) + ggml-base-q5_1.bin (60 MB ultra-light fallback)",
    verdict: "Selected primary native Android offline engine + ONNX Whisper mirror in Browser WASM/WebGPU.",
  },
  {
    engine: "sherpa-onnx",
    hindiSupport: "Good with SenseVoice/Whisper ONNX; streaming Zipformer mostly monolingual",
    englishSupport: "Very fast streaming EN Zipformer (~70 MB)",
    codeSwitching: "Weak in monolingual Zipformer; strong only when wrapping Whisper ONNX (~244 MB)",
    memoryFootprint: "~280 MB (Zipformer) / ~520 MB (Whisper Small int8 ONNX)",
    speedOn6GbAndroid: "Very fast real-time streaming; slightly higher APK/native binary footprint",
    recommendedModel: "sherpa-onnx-whisper-small (int8) in Browser via ONNX Runtime Web / Transformers.js",
    verdict: "Used via ONNX Runtime Web inside the Browser Worker for cross-platform offline Whisper execution.",
  },
];

export const LOCAL_SPEECH_MODELS: Record<
  LocalSpeechModelId,
  LocalSpeechModelSpec
> = {
  "whisper-small-q8": {
    id: "whisper-small-q8",
    name: "Whisper Small Multilingual (q8 ONNX / Q5_1)",
    browserHfRepo: "Xenova/whisper-small",
    androidWhisperCppFile: "ggml-small-q5_1.bin",
    androidWhisperCppUrl:
      "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
    downloadSizeMb: 240,
    estimatedPeakRamMb: 540,
    supportsHindi: true,
    supportsEnglish: true,
    supportsCodeSwitching: true,
    recommendedFor:
      "Recommended for Hindi, English, and Hindi-English code-switching accuracy on 6 GB RAM.",
    runtimeNotes:
      "Downloads once to persistent browser Cache API / native filesDir and runs completely offline via Web Worker.",
  },
  "whisper-base-q8": {
    id: "whisper-base-q8",
    name: "Whisper Base Multilingual (q8 ONNX / Q5_1)",
    browserHfRepo: "Xenova/whisper-base",
    androidWhisperCppFile: "ggml-base-q5_1.bin",
    androidWhisperCppUrl:
      "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin",
    downloadSizeMb: 105,
    estimatedPeakRamMb: 290,
    supportsHindi: true,
    supportsEnglish: true,
    supportsCodeSwitching: false,
    recommendedFor:
      "Fastest low-memory English notes (~2.5× faster on mobile CPU, smaller 105 MB download).",
    runtimeNotes:
      "Suited for battery-saver English capture; Hindi-English code-switching is noticeably weaker than Whisper Small.",
  },
};

export const LOCAL_LLM_MODELS: Record<LocalLlmModelId, LocalLlmModelSpec> = {
  "qwen2.5-0.5b-q4": {
    id: "qwen2.5-0.5b-q4",
    name: "Qwen 2.5 0.5B Instruct (Q4_K_M GGUF via llama.cpp)",
    ggufUrl:
      "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf",
    downloadSizeMb: 405,
    estimatedPeakRamMb: 780,
    contextLength: 2048,
    recommendedFor:
      "True on-device llama.cpp WASM inference that stays safely inside Chrome/Android WebView WASM memory ceilings while supporting English + Hindi.",
    androidRecommendedModel: "Qwen2.5-1.5B-Instruct-Q4_K_M.gguf (Native JNI)",
    androidRecommendedSizeMb: 1120,
    androidRecommendedRamMb: 1650,
  },
  "heuristic-fast": {
    id: "heuristic-fast",
    name: "Zero-RAM Deterministic Schema Extractor",
    ggufUrl: "",
    downloadSizeMb: 0,
    estimatedPeakRamMb: 8,
    contextLength: 8192,
    recommendedFor:
      "Instant (<15 ms) on-device fact/idea/preference extraction, Hindi/Hinglish/English classification, duplicate check, and schema validation when RAM is tight or recording is active.",
    androidRecommendedModel: "On-device deterministic Kotlin extractor",
    androidRecommendedSizeMb: 0,
    androidRecommendedRamMb: 4,
  },
};
