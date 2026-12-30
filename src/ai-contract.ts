export const providers = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "nebius",
  "ollama",
  "ollamaLocal",
] as const;
export type ProviderId = (typeof providers)[number];
export const names = {
  openai: "OpenAI",
  anthropic: "Claude",
  gemini: "Gemini",
  openrouter: "OpenRouter",
  nebius: "Nebius",
  ollama: "Ollama Cloud",
  ollamaLocal: "Ollama local",
};
export const models = {
  openai: ["gpt-5.4-mini", "gpt-6-luna", "gpt-6.2-sol"],
  anthropic: ["claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-6"],
  gemini: ["gemini-3.5-flash-lite", "gemini-3.8-flash"],
  nebius: ["nvidia/Nemotron-3_5-Lightning", "nvidia/Nemotron-3.5-Super-VL"],
  ollama: ["gemma4:31b", "gpt-oss:20b"],
  ollamaLocal: ["gemma3:4b", "llama3.2:3b", "qwen3:4b"],
  openrouter: ["openai/gpt-5.4-mini", "anthropic/claude-sonnet-4.6"],
};
export const voices = ["local", "whisper-1", "gpt-transcribe"] as const;
export type Routes = Partial<Record<"reading" | "automation", ProviderId>>;
export type Preferences = {
  routes?: Routes;
  writer: "demo" | "device" | ProviderId;
  models: Record<ProviderId, string>;
  voice: (typeof voices)[number];
  style: string;
  daily: number;
};
export const defaults: Preferences = {
  writer: "demo",
  voice: "local",
  style: "",
  daily: 100,
  models: {
    openai: models.openai[0],
    anthropic: models.anthropic[0],
    gemini: models.gemini[0],
    openrouter: models.openrouter[0],
    nebius: models.nebius[0],
    ollama: models.ollama[0],
    ollamaLocal: models.ollamaLocal[0],
  },
};
export type Profile = Preferences & {
  nativeVoice?: boolean;
  mailbox?: string;
  independent?: boolean;
  localRuntime: boolean;
  protectedAi: boolean;
  keys: ProviderId[];
  revision: string;
  viewer: string;
  used: number;
};
export const isProvider = (s: unknown): s is ProviderId =>
  providers.some((x) => x === s);
export const audioTypes: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/x-m4a": "m4a",
};
export const maxAudio = 8 * 1024 * 1024;
