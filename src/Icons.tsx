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
export const brandIcons = {
  nebius: "cloud-computing",
  ollama: "cloud-lock",
  ollamaLocal: "server-2",
  smtp: "send",
  openai: "brand-openai",
  anthropic: "brand-claude",
  gemini: "brand-google-gemini",
  openrouter: "route",
  gmail: "brand-gmail",
  microsoft: "brand-windows-filled",
  imap: "mail-forward",
  pop: "mail-down",
  mcp: "mcp",
  voice: "waveform",
  device: "device-desktop",
  demo: "brain-ai",
} as const;
export function Brand({ id }: { id: keyof typeof brandIcons }) {
  return (
    <span className={"aiBrand " + id}>
      <SymbolIcon name={brandIcons[id]} size={23} />
    </span>
  );
}
