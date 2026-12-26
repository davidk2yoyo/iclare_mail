import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { aiRequest } from "../../server/api.ts";
export const fake = "fictional-key-for-testing-only";
export function gateway(answer) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(new URL("../../server/0001_ai.sql", import.meta.url), "utf8"),
  );
  const env = {
    ICLARE_VAULT_KEY: randomBytes(32).toString("base64"),
    DB: {
      prepare: (sql) => ({
        bind: (...args) => ({
          first: () => db.prepare(sql).get(...args),
          run: () => ({ meta: db.prepare(sql).run(...args) }),
        }),
      }),
    },
  };
  const calls = [];
  const send = async (url, options) => {
    calls.push({ url, ...options });
    return Response.json({
      output: [
        {
          content: [
            {
              type: "output_text",
              text: answer?.(calls.length) ?? "Respuesta de prueba",
            },
          ],
        },
      ],
      text: "Texto dictado",
    });
  };
  async function api(
    path,
    profile,
    body,
    uid = "alice",
    transport = send,
    headers = {},
  ) {
    const audio = body instanceof Blob;
    return aiRequest(
      new Request("https://test.invalid/api/ai/" + path, {
        method: profile ? "POST" : "GET",
        headers: {
          "x-iclare": "1",
          ...(profile
            ? {
                "x-iclare-viewer": profile.viewer,
                "x-iclare-revision": profile.revision,
                "x-iclare-approve": "once",
                "x-iclare-language": "es",
                "content-type": audio ? body.type : "application/json",
              }
            : {}),
          ...headers,
        },
        body: audio ? body : JSON.stringify(body),
      }),
      env,
      uid,
      transport,
    );
  }
  return { api, calls, db, env, send };
}
