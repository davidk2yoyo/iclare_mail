// SPDX-License-Identifier: Apache-2.0
export type Delta = (text: string) => void;
export type Phase = "thinking" | "writing";
/** The answer ended at the output limit. What was written so far is kept. */
export class CutError extends Error {
  partial: string;
  constructor(partial: string) {
    super("space");
    this.partial = partial;
  }
}
// Only display text deltas. Never expose reasoning, tool calls or provider metadata.
export async function streamText(
  response: Response,
  delta: Delta,
  progress?: (phase?: Phase) => void,
) {
  if (!response.body) throw Error();
  const decoder = new TextDecoder();
  let suppress = false;
  let pending = "",
    text = "",
    finished = false,
    cut = false,
    size = 0;
  const reader = response.body.getReader();
  function accept(line: string) {
    if (line.startsWith("data:")) line = line.slice(5).trim();
    if (line === "[DONE]") {
      finished = true;
      return;
    }
    if (!line.startsWith("{")) return;
    const event = JSON.parse(line);
    if (event.error || /^(response.failed|error)$/.test(event.type))
      throw Error();
    if (
      event.done_reason === "length" ||
      event.choices?.[0]?.finish_reason === "length" ||
      event.type === "response.incomplete" ||
      event.response?.status === "incomplete"
    )
      cut = finished = true;
    // Some gateways close after the reason without sending [DONE].
    if (
      event.done === true ||
      event.type === "response.completed" ||
      event.choices?.[0]?.finish_reason
    )
      finished = true;
    const hidden = event.choices?.[0]?.delta;
    if (
      hidden?.reasoning_content ||
      hidden?.reasoning ||
      event.message?.thinking
    )
      progress?.("thinking");
    const token =
      event.type === "response.output_text.delta"
        ? event.delta
        : (event.message?.content ?? event.choices?.[0]?.delta?.content);
    if (typeof token === "string" && token) {
      if (text.length + token.length > 12000) throw Error("unusable");
      progress?.("writing");
      const part = token.slice(0, 12000 - text.length);
      text += part;
      if (part.includes("<")) suppress = true;
      if (!suppress) delta(part);
    }
  }
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      progress?.();
      size += value.byteLength;
      if (size > 12 * 1024 * 1024) throw Error();
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) accept(line.trim());
    }
    if (!finished) accept((pending + decoder.decode()).trim());
    if (!finished) throw Error();
    if (cut) throw new CutError(text);
    return text;
  } finally {
    await reader.cancel().catch(() => {});
  }
}
