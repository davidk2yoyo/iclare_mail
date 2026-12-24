import { icons } from "@iconify-json/tabler";
import { writeFileSync } from "node:fs";
const list =
  `atom inbox star file-pencil send archive trash robot automation plug activity user clock cloud-download brand-openai brand-claude brand-anthropic brand-google-gemini brand-gmail brand-windows-filled route mcp mail-cog mail-forward mail-down cloud-lock cloud-upload adjustments-horizontal settings key lock lock-open writing brain brain-ai microphone microphone-off waveform device-desktop shield-check circle-check check x circle-plus trash test-pipe volume headphones file-music player-stop login external-link command clipboard-copy message-chatbot book sparkles language world user-circle address-book search server folder bolt palette database clock help alert-circle eye eye-off wand text-size notes file-text download cloud-computing server-2 mail-check refresh arrow-right chevron-right plug-connected`.split(
    " ",
  );
const data = {};
for (const name of list) {
  const icon = icons.icons[name];
  if (!icon) throw Error(name);
  data[name] = { body: icon.body, width: 24, height: 24 };
}
writeFileSync("src/icon-data.json", JSON.stringify(data, null, 2) + "\n");
