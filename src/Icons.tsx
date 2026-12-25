import { Icon } from "@iconify/react/offline";
import data from "./icon-data.json";
export type Glyph = keyof typeof data;
export function SymbolIcon({
  name,
  size = 19,
}: {
  name: Glyph;
  size?: number;
}) {
  return (
    <Icon icon={data[name]} width={size} height={size} aria-hidden="true" />
  );
}
const marks = {
  openai: "openai",
  anthropic: "anthropic",
  gemini: "gemini",
  ollama: "ollama",
  ollamaLocal: "ollama",
  nebius: "nebius",
  openrouter: "openrouter",
  gmail: "gmail",
  microsoft: "microsoft",
} as const;
const symbols = {
  smtp: "send",
  imap: "mail-forward",
  pop: "mail-down",
  mcp: "mcp",
  voice: "waveform",
  device: "device-desktop",
  demo: "writing",
} as const;
export function Brand({
  id,
}: {
  id: keyof typeof marks | keyof typeof symbols;
}) {
  return (
    <span className={"aiBrand " + id}>
      {id in marks ? (
        <img
          src={"/providers/" + marks[id as keyof typeof marks] + ".svg"}
          width={23}
          height={23}
          alt=""
        />
      ) : (
        <SymbolIcon name={symbols[id as keyof typeof symbols]} size={23} />
      )}
    </span>
  );
}
