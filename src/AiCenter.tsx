import { useEffect, useState } from "react";
import { Brand, SymbolIcon as I } from "./Icons";
import {
  defaults,
  models,
  names,
  providers,
  voices,
  isProvider,
  type ProviderId,
  type Preferences,
} from "./ai-contract";
import { useAi, errorText, type Tr } from "./AiSession";
import "./ai-center.css";
const links = {
  nebius: "https://tokenfactory.nebius.com/project/api-keys",
  ollama: "https://ollama.com/settings/keys",
  ollamaLocal: "https://ollama.com/download",
  openai: "https://platform.openai.com/api-keys",
  anthropic: "https://console.anthropic.com/settings/keys",
  gemini: "https://aistudio.google.com/apikey",
  openrouter: "https://openrouter.ai/settings/keys",
};
export function AiCenter({
  tr,
  initial,
  onEdit,
}: {
  onEdit?: (dirty: boolean, busy: boolean) => void;
  tr: Tr;
  initial?: ProviderId;
}) {
  const { profile, pending, refresh, save, invoke } = useAi();
  const [id, select] = useState<ProviderId>(
    initial ??
      (profile && isProvider(profile.writer) ? profile.writer : "openai"),
  );
  const [changes, stage] = useState<Preferences>();
  const [key, secret] = useState("");
  const [msg, notify] = useState("");
  const [busy, wait] = useState(false);
  const [decision, ask] = useState<"test" | "remove">();
  const [error, warn] = useState(false);

  const prefs = changes ?? profile ?? defaults;
  const onMachine = id === "ollamaLocal";
  const saved = profile?.keys.includes(id);
  const has = (p: ProviderId) =>
    p === "ollamaLocal"
      ? !!profile?.localRuntime
      : profile?.keys.includes(p) || (p === id && !!key.trim());
  const local = profile?.localRuntime;
  function update(v: Partial<Preferences>) {
    stage({ ...prefs, ...v });
    notify("");
    ask(undefined);
  }
  function choose(value: ProviderId) {
    if (value === id) return;
    if (
      (changes || key) &&
      !confirm(
        tr("Discard unsaved changes?", "¿Descartar cambios sin guardar?"),
      )
    )
      return;
    select(value);
    stage(undefined);
    secret("");
    ask(undefined);
    notify("");
  }
  async function submit(action: "save" | "remove" | "test") {
    if (!profile || busy) return;
    wait(true);
    notify("");
    warn(false);
    ask(undefined);
    try {
      if (action === "test") {
        await invoke("test", { provider: id });
        notify(
          tr(
            "The model responded successfully.",
            "El modelo respondió correctamente.",
          ),
        );
      } else {
        const remove = action === "remove";
        const {
          models: choices,
          voice,
          writer,
          style,
          daily,
        } = remove ? profile : prefs;
        await save({
          id,
          key: remove ? undefined : key.trim() || undefined,
          remove,
          prefs: {
            models: choices,
            style,
            daily,
            writer: remove && writer === id ? "demo" : writer,
            voice: remove && id === "openai" ? "local" : voice,
          },
        });
        stage(undefined);
        secret("");
        notify(
          remove
            ? tr("Key removed from iClare.", "Clave eliminada de iClare.")
            : tr(
                "Saved. Check the connection before using the model.",
                "Guardado. Verifica la conexión antes de usar el modelo.",
              ),
        );
      }
    } catch (e) {
      warn(true);
      notify(errorText(e, tr));
    } finally {
      wait(false);
    }
  }
  const writerName = (v: Preferences["writer"]) =>
    isProvider(v)
      ? names[v]
      : v === "demo"
        ? tr("Local templates", "Plantillas locales")
        : tr("On-device AI", "IA del dispositivo");
  const dirty = !!(changes || key);
  useEffect(() => onEdit?.(dirty, busy), [onEdit, dirty, busy]);
  return (
    <div className="history studio aiCenter">
      <h1>{tr("AI settings", "Configuración de IA")}</h1>
      <p>
        {tr(
          "Choose how iClare writes and transcribes for your profile across mailboxes.",
          "Elige cómo redactar y transcribir en todos los buzones de tu perfil.",
        )}
      </p>
      <div className="centerGrid">
        <div className="providerRail">
          <section className="glass">
            <h2>
              <I name="brain-ai" />
              {tr("Providers", "Proveedores")}
            </h2>
            {providers.map((p) => (
              <button
                key={p}
                disabled={busy}
                aria-pressed={id === p}
                onClick={() => choose(p)}
              >
                <Brand id={p} />
                <span>
                  <b>{names[p]}</b>
                  <span>
                    {p === "openai"
                      ? "GPT · Whisper"
                      : p === "anthropic"
                        ? "Anthropic"
                        : p === "gemini"
                          ? "Google"
                          : p === "nebius"
                            ? "Token Factory"
                            : p === "ollama"
                              ? "ollama.com"
                              : p === "ollamaLocal"
                                ? tr("This computer", "Este equipo")
                                : tr("Model router", "Catálogo de modelos")}
                  </span>
                </span>
                {p === "ollamaLocal" ? (
                  <I name="device-desktop" />
                ) : profile?.keys.includes(p) ? (
                  <I name="circle-check" />
                ) : (
                  <I name="circle-plus" />
                )}
              </button>
            ))}
          </section>
          <section className="glass aiMeter">
            <h2>
              <I name="activity" />
              {tr("Today", "Hoy")}
            </h2>
            <b>
              {profile?.used ?? 0} / {profile?.daily ?? defaults.daily}
            </b>
            <progress
              aria-label={tr("Daily usage", "Uso diario")}
              max={profile?.daily ?? 30}
              value={profile?.used ?? 0}
            />
            <p>
              {tr(
                "Requests, including connection checks and failed attempts. Resets at midnight UTC.",
                "Solicitudes, incluidas verificaciones e intentos fallidos. Se reinicia a medianoche UTC.",
              )}
            </p>
          </section>
        </div>
        <section className="glass setup">
          <div className="providerHeading">
            <Brand id={id} />
            <h2>{names[id]}</h2>
            <span className="badgeState">
              <I
                name={onMachine ? "server" : saved ? "lock" : "key"}
                size={15}
              />
              {onMachine
                ? tr("No API key", "Sin clave API")
                : saved
                  ? tr("Key saved", "Clave guardada")
                  : tr("No key", "Sin clave")}
            </span>
          </div>
          {!profile ? (
            <div className="serviceAlert" role="status">
              {pending
                ? tr("Loading profile…", "Cargando perfil…")
                : tr(
                    "The AI service is unavailable. Check the connection before saving a key.",
                    "La configuración requiere el sitio privado o el servidor local de IA. No se pueden guardar claves aquí.",
                  )}
              {!pending && (
                <button onClick={refresh}>
                  <I name="cloud-download" />
                  {tr("Retry", "Reintentar")}
                </button>
              )}
            </div>
          ) : (
            <p className="vaultNotice">
              <I name="shield-check" />
              {local
                ? tr(
                    "Local session only. Keys expire on server restart.",
                    "Sesión local. Las claves se borran al reiniciar el servidor.",
                  )
                : tr(
                    "Keys are encrypted per user. Only the selected provider receives its key.",
                    "Claves cifradas por usuario. Solo cada proveedor recibe su propia clave.",
                  )}
            </p>
          )}
          {onMachine && (
            <div className="localGuide">
              <p>
                {local
                  ? tr(
                      "Use an installed model on port 11434. Disable Ollama cloud features before working with private text.",
                      "Usa un modelo instalado en el puerto 11434. Desactiva la nube de Ollama antes de trabajar con texto privado.",
                    )
                  : tr(
                      "To use models on your computer, run iClare Mail locally with npm run local. For this site choose Ollama Cloud.",
                      "Para usar modelos de tu equipo, inicia iClare Mail con npm run local. Para este sitio elige Ollama Cloud.",
                    )}
              </p>
              <a
                href={links.ollamaLocal}
                target="_blank"
                rel="noopener noreferrer"
              >
                <I name="download" />
                {tr("Install Ollama", "Instalar Ollama")}
              </a>
              {!local && (
                <button onClick={() => choose("ollama")}>
                  <I name="cloud-lock" />
                  Ollama Cloud
                </button>
              )}
            </div>
          )}
          <fieldset disabled={!profile || busy || (onMachine && !local)}>
            {!onMachine && (
              <>
                <div className="controlName">
                  <label htmlFor="apiKey">
                    <I name="key" />
                    {tr("API key", "Clave API")}
                  </label>
                  <a href={links[id]} rel="noopener noreferrer" target="_blank">
                    {tr("Get a key", "Obtener clave")}
                    <I name="external-link" size={15} />
                  </a>
                </div>
                <input
                  id="apiKey"
                  type="password"
                  autoComplete="new-password"
                  maxLength={2048}
                  spellCheck={false}
                  value={key}
                  placeholder={
                    saved
                      ? tr(
                          "Enter a new key to replace",
                          "Introduce otra clave para reemplazarla",
                        )
                      : tr(
                          "Paste your personal API key",
                          "Pega tu clave API personal",
                        )
                  }
                  onChange={(e) => {
                    secret(e.target.value);
                    notify("");
                    ask(undefined);
                  }}
                />
              </>
            )}
            <label htmlFor="modelId">
              <I name="brain" />
              {tr("Writing model ID", "Modelo de escritura")}
            </label>
            <input
              id="modelId"
              list="modelChoices"
              autoComplete="off"
              spellCheck={false}
              value={prefs.models[id]}
              onChange={(e) =>
                update({
                  models: { ...prefs.models, [id]: e.target.value.trim() },
                })
              }
            />
            <datalist id="modelChoices">
              {models[id].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <div className="quickModels">
              {models[id].map((m) => (
                <button
                  key={m}
                  aria-pressed={prefs.models[id] === m}
                  onClick={() =>
                    update({ models: { ...prefs.models, [id]: m } })
                  }
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="choiceGrid">
              <label>
                <span>
                  <I name="writing" />
                  {tr("Default writer", "Redacción")}
                </span>
                <select
                  value={prefs.writer}
                  onChange={(e) =>
                    update({ writer: e.target.value as Preferences["writer"] })
                  }
                >
                  {(["demo", "device", ...providers] as const).map((p) => (
                    <option
                      key={p}
                      value={p}
                      disabled={isProvider(p) && !has(p)}
                    >
                      {writerName(p)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>
                  <I name="microphone" />
                  {tr("Dictation", "Dictado")}
                </span>
                <select
                  value={prefs.voice}
                  onChange={(e) =>
                    update({ voice: e.target.value as Preferences["voice"] })
                  }
                >
                  {voices.map((p) => (
                    <option
                      key={p}
                      disabled={p !== "local" && !has("openai")}
                      value={p}
                    >
                      {p === "local"
                        ? tr("On device", "En el dispositivo")
                        : p === "whisper-1"
                          ? "Whisper · OpenAI"
                          : "GPT Transcribe · OpenAI"}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {has(id) && prefs.writer !== id && (
              <p>
                {tr("Choose ", "Elige ") +
                  names[id] +
                  tr(
                    " under Default writer to use it in the editor.",
                    " en Redacción para usarlo en el editor.",
                  )}
              </p>
            )}
            {prefs.voice === "whisper-1" && (
              <p>
                {tr(
                  "OpenAI plans to retire whisper-1 on 26 Feb 2027. GPT Transcribe is also available.",
                  "OpenAI retirará whisper-1 el 26 de febrero de 2027. También puedes usar GPT Transcribe.",
                )}
              </p>
            )}
            {!onMachine &&
              prefs.voice === "local" &&
              id !== "openai" &&
              !has("openai") && (
                <p>
                  {tr(
                    "Whisper requires an OpenAI API key.",
                    "Whisper requiere una clave API de OpenAI.",
                  )}
                </p>
              )}
            <details className="aiMore">
              <summary>
                <I name="adjustments-horizontal" />
                {tr(
                  "Writing style and daily limit",
                  "Estilo de escritura y límite diario",
                )}
              </summary>
              <label>
                {tr(
                  "Instructions included in writing requests",
                  "Instrucciones incluidas en las solicitudes de escritura",
                )}
                <textarea
                  rows={2}
                  maxLength={600}
                  value={prefs.style}
                  onChange={(e) => update({ style: e.target.value })}
                  placeholder={tr(
                    "Keep it concise. Use a warm tone.",
                    "Sé breve y mantén un tono cercano.",
                  )}
                />
              </label>
              <label>
                {tr("Requests per day (1–200)", "Solicitudes al día (1–200)")}
                <input
                  type="number"
                  min="1"
                  max="200"
                  value={prefs.daily || ""}
                  onChange={(e) => update({ daily: Number(e.target.value) })}
                />
              </label>
            </details>
            <p>
              {tr(
                "APIs are billed separately from ChatGPT and Claude subscriptions. You approve each transfer.",
                "Las API se cobran aparte de las suscripciones de ChatGPT y Claude. Tú autorizas cada envío de datos.",
              )}
            </p>
            {decision ? (
              <div className="decision">
                <p>
                  {decision === "test" && onMachine
                    ? tr(
                        "Check the installed model without email content?",
                        "¿Verificar el modelo instalado sin enviar correos?",
                      )
                    : decision === "test"
                      ? tr(
                          "Send a short verification request to ",
                          "¿Enviar una solicitud de verificación a ",
                        ) +
                        prefs.models[id] +
                        tr(
                          "? This may incur charges. No mail is included.",
                          "? Puede tener coste. No incluye correos.",
                        )
                      : tr(
                          "Remove this key and disable its features? This does not revoke it at the provider.",
                          "¿Quitar la clave y desactivar sus funciones? Esto no la revoca en el proveedor.",
                        )}
                </p>
                <button onClick={() => ask(undefined)}>
                  <I name="x" />
                  {tr("Cancel", "Cancelar")}
                </button>
                <button className="primary" onClick={() => submit(decision)}>
                  <I name={decision === "test" ? "test-pipe" : "trash"} />
                  {decision === "test"
                    ? tr("Check connection", "Verificar conexión")
                    : tr("Confirm removal", "Confirmar eliminación")}
                </button>
              </div>
            ) : (
              <div className="configActions">
                {saved && (
                  <button disabled={dirty} onClick={() => ask("remove")}>
                    <I name="trash" />
                    {tr("Remove", "Quitar")}
                  </button>
                )}
                {(saved ||
                  (onMachine && local && profile?.revision !== "new")) && (
                  <button disabled={dirty} onClick={() => ask("test")}>
                    <I name="test-pipe" />
                    {tr("Check model", "Verificar modelo")}
                  </button>
                )}
                <button
                  className="primary"
                  disabled={
                    !dirty ||
                    (!has(id) && prefs.writer === id) ||
                    (!has("openai") && prefs.voice !== "local")
                  }
                  onClick={() => submit("save")}
                >
                  <I name="check" />
                  {busy
                    ? tr("Working…", "Procesando…")
                    : tr("Save changes", "Guardar cambios")}
                </button>
              </div>
            )}
            {msg && <p role={error ? "alert" : "status"}>{msg}</p>}
          </fieldset>
        </section>
      </div>
    </div>
  );
}
