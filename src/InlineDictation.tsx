import { useEffect, useRef, useState } from "react";
import { Mic, Square, X, LoaderCircle } from "lucide-react";
import { errorText, useAi, type Tr } from "./AiSession";
import "./inline-voice.css";

function audioClip(frames: Int16Array[], cloud: boolean) {
  const count = frames.reduce((n, f) => n + f.byteLength, 0);
  const bytes = new Uint8Array(count + (cloud ? 44 : 0));
  if (cloud) {
    const view = new DataView(bytes.buffer);
    for (const [at, label] of [
      [0, "RIFF"],
      [8, "WAVEfmt "],
      [36, "data"],
    ] as const)
      bytes.set(new TextEncoder().encode(label), at);
    for (const [at, n] of [
      [4, count + 36],
      [16, 16],
      [24, 16000],
      [28, 32000],
      [40, count],
    ])
      view.setUint32(at, n, true);
    for (const [at, n] of [
      [20, 1],
      [22, 1],
      [32, 2],
      [34, 16],
    ])
      view.setUint16(at, n, true);
  }
  let i = cloud ? 44 : 0;
  for (const f of frames) {
    bytes.set(new Uint8Array(f.buffer, f.byteOffset, f.byteLength), i);
    i += f.byteLength;
  }
  return new Blob([bytes], { type: cloud ? "audio/wav" : "audio/pcm" });
}

let owner: AbortController | undefined;
export function InlineDictation({
  tr,
  insert,
  label,
  onActive,
}: {
  tr: Tr;
  insert: (s: string) => void;
  label: string;
  onActive?: (v: boolean) => void;
}) {
  const { profile, invoke } = useAi();
  const cloud = !!profile && profile.voice !== "local";
  const [phase, set] = useState<"idle" | "request" | "listen" | "decode">(
    "idle",
  );
  const [issue, warn] = useState("");
  const [partial, caption] = useState("");
  const [levels, wave] = useState<number[]>([]);
  const [seconds, tick] = useState(0);
  const session = useRef<{ end: () => void; cancel: () => void } | null>(null);
  const latest = useRef(insert);
  latest.current = insert;
  useEffect(() => {
    function hidden() {
      if (document.hidden) session.current?.cancel();
    }
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      session.current?.cancel();
    };
  }, [profile?.revision]);
  async function start() {
    if (!cloud && !profile?.nativeVoice) {
      warn(errorText(Error("speech"), tr));
      return;
    }
    if (owner) {
      warn(
        tr(
          "Stop the other microphone first.",
          "Detén primero el otro micrófono.",
        ),
      );
      return;
    }
    const control = new AbortController();
    owner = control;
    const signal = control.signal;
    let media: MediaStream | undefined,
      ctx: AudioContext | undefined,
      node: AudioWorkletNode | undefined;
    let frames: Int16Array[] = [],
      total = 0,
      silence = 0,
      spoken = false,
      finished = false,
      inserted = false;
    let timer = 0;
    let queue = Promise.resolve();
    let pending = 0;
    let nextPreview = 28;
    // Coalesce live previews when the CPU falls behind. Final phrases always take priority.
    function preview() {
      if (cloud || pending || !spoken || frames.length < nextPreview) return;
      const phrase = frames;
      nextPreview = frames.length + 32;
      const audio = audioClip(frames, false);
      pending++;
      queue = queue
        .then(async () => {
          if (signal.aborted || finished || frames !== phrase) return;
          const text = await invoke(
            "transcribe",
            audio,
            signal,
            tr("en", "es"),
          );
          if (!signal.aborted && !finished && frames === phrase)
            caption(text.trim());
        })
        .catch(() => {
          /* Short partials may contain silence. Always decode the final phrase. */
        })
        .finally(() => {
          pending--;
        });
    }
    function release() {
      window.clearTimeout(timer);
      if (node) {
        node.port.onmessage = null;
        node.disconnect();
        node.port.close();
        node = undefined;
      }
      media?.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
      ctx = undefined;
    }
    function cancel() {
      if (signal.aborted) return;
      control.abort();
      release();
      frames = [];
      if (owner === control) owner = undefined;
      session.current = null;
      caption("");
      wave([]);
      set("idle");
      onActive?.(false);
    }
    function flush() {
      const chunk = frames;
      nextPreview = 28;
      frames = [];
      silence = 0;
      spoken = false;
      if (chunk.length < 3) return;
      pending++;
      queue = queue
        .then(async () => {
          if (signal.aborted) return;
          const text = await invoke(
            "transcribe",
            audioClip(chunk, cloud),
            signal,
            tr("en", "es"),
          );
          if (!signal.aborted && text.trim()) {
            caption("");
            latest.current(text.trim());
            inserted = true;
          }
        })
        .catch((e) => {
          if (!signal.aborted) {
            warn(errorText(e, tr));
            cancel();
          }
        })
        .finally(() => {
          pending--;
        });
    }
    function end() {
      if (finished || signal.aborted) return;
      finished = true;
      release();
      set("decode");
      if (spoken) flush();
      void queue.then(() => {
        if (signal.aborted) return;
        if (!inserted) warn(errorText(Error("silence"), tr));
        cancel();
      });
    }
    session.current = { end, cancel };
    warn("");
    tick(0);
    set("request");
    onActive?.(true);
    try {
      ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.resume();
      if (signal.aborted) return;
      await ctx.audioWorklet.addModule("/voice-processor.js");
      if (signal.aborted) return;
      media = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      if (signal.aborted) {
        release();
        return;
      }
      if (ctx.sampleRate !== 16000) throw Error();
      node = new AudioWorkletNode(ctx, "iclare-voice", {
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      node.port.onmessage = ({ data }: { data: Int16Array }) => {
        if (signal.aborted || finished) return;
        let power = 0;
        for (const v of data) power += v * v;
        const rms = Math.sqrt(power / data.length);
        wave((history) => [
          ...history.slice(-23),
          Math.min(1, Math.log1p(rms / 75) / 4),
        ]);
        if (rms > 70) {
          spoken = true;
          silence = 0;
        } else silence++;
        frames.push(data);
        total++;
        if (total % 20 === 0) tick(total / 20);
        if (
          !cloud &&
          spoken &&
          ((silence >= 10 && frames.length >= 24) || frames.length >= 200)
        )
          flush();
        else preview();
        if (!spoken && frames.length > 10) frames.shift();
        if (total >= 2400) end();
      };
      node.onprocessorerror = () => {
        warn(tr("Audio capture failed.", "Falló la captura de audio."));
        cancel();
      };
      media.getAudioTracks()[0].onended = end;
      ctx.createMediaStreamSource(media).connect(node);
      node.connect(ctx.destination);
      timer = window.setTimeout(end, 120000);
      set("listen");
    } catch (e) {
      if (signal.aborted) return;
      warn(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? tr(
              "Allow microphone access in your system settings.",
              "Permite el acceso al micrófono en los ajustes del sistema.",
            )
          : tr(
              "Check your microphone and try again.",
              "Revisa el micrófono y vuelve a intentarlo.",
            ),
      );
      cancel();
    }
  }
  const name = cloud
    ? tr(
        "Dictate and send audio to OpenAI when stopped (paid)",
        "Dictar y enviar audio a OpenAI al detener (con coste)",
      )
    : label;
  return (
    <span className={"inlineVoice " + phase}>
      {phase === "idle" ? (
        <button
          type="button"
          aria-label={name}
          disabled={!profile}
          title={name}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void start()}
        >
          <Mic size={19} />
          {cloud && <span>OpenAI · $</span>}
        </button>
      ) : (
        <>
          {phase === "listen" ? (
            <button
              type="button"
              className="stopCapture"
              onClick={() => session.current?.end()}
              aria-label={
                cloud
                  ? tr(
                      "Stop and transcribe with OpenAI",
                      "Detener y transcribir con OpenAI",
                    )
                  : tr("Stop dictation", "Detener dictado")
              }
            >
              <Square size={12} fill="currentColor" />
              <span aria-hidden="true" className="audioWave">
                {Array.from({ length: 24 }, (_, i) => (
                  <i
                    key={i}
                    style={{
                      height:
                        3 +
                        Math.round(21 * (levels[i - 24 + levels.length] ?? 0)),
                    }}
                  />
                ))}
              </span>
              {cloud ? "OpenAI" : tr("Listening", "Escuchando")} ·{" "}
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            </button>
          ) : (
            <span role="status">
              <LoaderCircle size={16} />
              {phase === "request"
                ? tr("Microphone…", "Micrófono…")
                : tr("Transcribing…", "Transcribiendo…")}
            </span>
          )}
          <button
            type="button"
            aria-label={tr("Cancel dictation", "Cancelar dictado")}
            onClick={() => session.current?.cancel()}
          >
            <X size={16} />
          </button>
          {partial && (
            <span
              className="liveWords"
              dir="auto"
              aria-label={tr("Live transcription", "Transcripción en directo")}
            >
              {partial}
            </span>
          )}
        </>
      )}
      {issue && (
        <span role="alert">
          {issue}
          <button
            type="button"
            onClick={() => warn("")}
            aria-label={tr("Dismiss", "Cerrar")}
          >
            <X size={14} />
          </button>
        </span>
      )}
    </span>
  );
}
