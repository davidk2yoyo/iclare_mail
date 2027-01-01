// SPDX-License-Identifier: Apache-2.0
import type { Tr } from "./AiSession";
/** What the one permission covers. The same words in Settings and in the chat. */
export const aiReach = (local: boolean, t: Tr) =>
  t(
    "It covers every account, and both reading and writing. It gets only the messages needed for what you ask, and the answers of the tools you connect. ",
    "Vale para todas tus cuentas, para leer y para escribir. Recibe solo los correos que hagan falta para lo que pidas y lo que contesten las herramientas que conectes. ",
  ) +
  (local
    ? t("Everything stays on this computer. ", "Todo queda en este equipo. ")
    : t(
        "It may have a cost, up to your daily limit. ",
        "Puede tener coste, hasta tu límite diario. ",
      )) +
  t(
    "You are not asked again. Nothing is sent without your approval. Take it back in Settings, AI, Clara.",
    "No se te vuelve a preguntar. Nada se envía sin tu aprobación. Lo retiras en Ajustes, IA, Clara.",
  );
