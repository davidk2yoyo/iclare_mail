// SPDX-License-Identifier: Apache-2.0
// Google and Microsoft: signing in with the browser, their calendars, and the
// registration of the app when this copy does not bring one.
import { useEffect, useRef, useState } from "react";
import {
  CalendarCheck,
  CalendarPlus,
  KeyRound,
  LogIn,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import type { Tr } from "./AiSession";
import { request, type Account, type Status } from "./MailConnections";
import { agendaChanged } from "./agenda";

export type Provider = "gmail" | "microsoft";
const names = { gmail: "Google", microsoft: "Microsoft" };
const callback = "http://127.0.0.1:4198/api/mail/callback";
/** Opens the browser and waits until the answer is in the list of accounts. */
function useSignIn(tr: Tr, state: Status, done: (s: Status) => void) {
  const [waiting, wait] = useState(false);
  const [problem, fail] = useState("");
  const timer = useRef<number>(undefined);
  const stop = () => {
    window.clearInterval(timer.current);
    wait(false);
  };
  useEffect(() => () => window.clearInterval(timer.current), []);
  async function go(
    kind: Provider,
    extra: object,
    ready: (a: Account) => boolean,
  ) {
    fail("");
    wait(true);
    const before = new Set(state.accounts.filter(ready).map((a) => a.id));
    try {
      await request("authorize", { kind, ...extra });
    } catch {
      wait(false);
      return fail(
        tr(
          "The browser could not be opened. Try again.",
          "No se pudo abrir el navegador. Inténtalo de nuevo.",
        ),
      );
    }
    const until = Date.now() + 5 * 60000;
    window.clearInterval(timer.current);
    timer.current = window.setInterval(() => {
      if (Date.now() > until) return stop();
      void request<Status>("status")
        .then((s) => {
          if (!s.accounts.some((a) => ready(a) && !before.has(a.id))) return;
          stop();
          done(s);
          agendaChanged();
        })
        .catch(() => {});
    }, 2000);
  }
  return { waiting, problem, go, stop };
}
function Waiting({ tr, stop }: { tr: Tr; stop: () => void }) {
  return (
    <p role="status" className="providerWait">
      {tr(
        "Finish in your browser. This window continues by itself.",
        "Termina en tu navegador. Esta ventana sigue sola.",
      )}{" "}
      <button type="button" className="link" onClick={stop}>
        {tr("Cancel", "Cancelar")}
      </button>
    </p>
  );
}
export function ProviderSignIn({
  tr,
  kind,
  state,
  set,
  arrived,
  manual,
}: {
  tr: Tr;
  kind: Provider;
  state: Status;
  set: (s: Status) => void;
  /** The account that has just entered. */
  arrived: (s: Status, a: Account) => void;
  /** Uses an app password instead. */
  manual: () => void;
}) {
  const provider = kind === "gmail" ? "google" : "microsoft";
  const name = names[kind];
  const mine = (a: Account) => a.kind === "imap" && a.provider === provider;
  const sign = useSignIn(tr, state, (s) => {
    const old = new Set(state.accounts.map((a) => a.id));
    const a = s.accounts.find((a) => mine(a) && !old.has(a.id));
    set(s);
    if (a) arrived(s, a);
  });
  const ready = state.oauth.includes(kind);
  const own = state.oauthOwn?.includes(kind);
  const [problem, fail] = useState("");
  const [saving, save] = useState(false);
  async function keep(v: object) {
    save(true);
    fail("");
    try {
      await request("oauth-app", { kind, ...v });
      set(await request<Status>("status"));
    } catch {
      fail(
        kind === "gmail"
          ? tr(
              "Check the data. The ID ends in .apps.googleusercontent.com",
              "Revisa los datos. El ID termina en .apps.googleusercontent.com",
            )
          : tr(
              "Check the data. The ID looks like 1a2b3c4d-…",
              "Revisa los datos. El ID se parece a 1a2b3c4d-…",
            ),
      );
    } finally {
      save(false);
    }
  }
  return (
    <div className="providerSign">
      {ready ? (
        <>
          <p>
            {tr(
              "You sign in on the page of " +
                name +
                ". iClare Mail never sees your password, and you can remove the access there at any time.",
              "Entras en la página de " +
                name +
                ". iClare Mail nunca ve tu contraseña, y puedes quitar el acceso allí cuando quieras.",
            )}
          </p>
          <ul>
            <li>
              <ShieldCheck size={16} />
              {tr(
                "Read, organize and send your mail, as with any account.",
                "Leer, organizar y enviar tu correo, como con cualquier cuenta.",
              )}
            </li>
            <li>
              <CalendarPlus size={16} />
              {tr(
                "Your calendar is optional: you add it afterwards.",
                "Tu calendario es opcional: lo añades después.",
              )}
            </li>
          </ul>
          {sign.waiting ? (
            <Waiting tr={tr} stop={sign.stop} />
          ) : (
            <button
              type="button"
              className="primary"
              onClick={() => void sign.go(kind, {}, mine)}
            >
              <LogIn size={17} />
              {tr("Sign in with ", "Entrar con ") + name}
            </button>
          )}
        </>
      ) : (
        <>
          <p>
            {tr(
              "Signing in with " +
                name +
                " is not active in this copy yet. You can connect the account now with an app password, and use its calendar by link.",
              "Entrar con " +
                name +
                " todavía no está activo en esta copia. Puedes conectar la cuenta ya con una contraseña de aplicación, y ver su calendario con su enlace.",
            )}
          </p>
          <button type="button" className="primary" onClick={manual}>
            <KeyRound size={17} />
            {tr("Use an app password", "Usar contraseña de aplicación")}
          </button>
        </>
      )}
      {(sign.problem || problem) && (
        <p role="alert">{sign.problem || problem}</p>
      )}
      <details>
        <summary>
          {tr(
            "I have my own registration in " + name,
            "Tengo mi propio registro en " + name,
          )}
        </summary>
        {own ? (
          <p>
            {tr(
              "Saved encrypted on this device.",
              "Guardado cifrado en este equipo.",
            )}{" "}
            <button
              type="button"
              className="link"
              disabled={saving}
              onClick={() => void keep({ clear: true })}
            >
              {tr("Remove it", "Quitarlo")}
            </button>
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const v = new FormData(e.currentTarget);
              void keep({
                clientId: String(v.get("id")).trim(),
                ...(kind === "gmail"
                  ? { clientSecret: String(v.get("secret")).trim() }
                  : {}),
              });
            }}
          >
            <label>
              {kind === "gmail"
                ? tr("Client ID", "ID de cliente")
                : tr("Application (client) ID", "Id. de aplicación (cliente)")}
              <input name="id" required maxLength={200} autoComplete="off" />
            </label>
            {kind === "gmail" && (
              <label>
                {tr("Client secret", "Secreto del cliente")}
                <input
                  name="secret"
                  type="password"
                  required
                  maxLength={200}
                  autoComplete="off"
                />
              </label>
            )}
            <p>
              <small>
                {tr(
                  "Type of app: desktop. Return address: ",
                  "Tipo de aplicación: escritorio. Dirección de retorno: ",
                )}
                <code>{callback}</code>
              </small>
            </p>
            <button className="outline" disabled={saving}>
              {tr("Save on this device", "Guardar en este equipo")}
            </button>
          </form>
        )}
      </details>
    </div>
  );
}
/** Calendar and access of an account that came in through the browser. */
export function ProviderAccess({
  tr,
  account,
  state,
  set,
}: {
  tr: Tr;
  account: Account;
  state: Status;
  set: (s: Status) => void;
}) {
  const kind: Provider = account.provider === "google" ? "gmail" : "microsoft";
  const name = names[kind];
  const sign = useSignIn(tr, state, set);
  const same = (a: Account) => a.id === account.id && !a.reauth;
  return (
    <div className="providerAccess" data-state={account.reauth ? "out" : "in"}>
      <p>
        {account.reauth ? (
          <TriangleAlert size={17} />
        ) : (
          <ShieldCheck size={17} />
        )}
        {account.reauth
          ? tr(
              name +
                " asks you to sign in again. Your saved mail is still here.",
              name +
                " pide que vuelvas a entrar. Tu correo guardado sigue aquí.",
            )
          : tr("Connected with ", "Conectada con ") + name}
      </p>
      {sign.waiting ? (
        <Waiting tr={tr} stop={sign.stop} />
      ) : account.reauth ? (
        <button
          type="button"
          className="primary"
          onClick={() =>
            void sign.go(
              kind,
              {
                id: account.id,
                ...(account.calendar ? { calendar: true } : {}),
              },
              same,
            )
          }
        >
          <LogIn size={16} />
          {tr("Sign in again", "Volver a entrar")}
        </button>
      ) : account.calendar ? (
        <p>
          <CalendarCheck size={16} />
          {tr("Its calendar is in the app.", "Su calendario está en la app.")}
        </p>
      ) : (
        <button
          type="button"
          className="outline"
          onClick={() =>
            void sign.go(
              kind,
              { id: account.id, calendar: true },
              (a) => same(a) && !!a.calendar,
            )
          }
        >
          <CalendarPlus size={16} />
          {tr("Add its calendar", "Añadir su calendario")}
        </button>
      )}
      {sign.problem && <p role="alert">{sign.problem}</p>}
    </div>
  );
}
