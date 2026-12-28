// SPDX-License-Identifier: Apache-2.0
// Connects an assistant, or a terminal, with iClare Mail while it is open.
//   node clara.mjs                      MCP over standard input and output
//   node clara.mjs tools                what can be done
//   node clara.mjs search_mail --text invoice --limit 5
import { createInterface } from "node:readline";
import { answer } from "./mail/mcp.mjs";
import { ToolError } from "./mail/tools.mjs";
import { levels, toolList } from "./mail/tool-list.mjs";
const url =
  "http://127.0.0.1:" + (Number(process.env.ICLARE_PORT) || 4198) + "/mcp";
const token = process.env.ICLARE_TOKEN ?? "";
const closed =
  "Open iClare Mail and check that Clara, Other assistants, is turned on. If the key was renewed, copy the connection again.";
let client = "";
class Closed extends Error {}
async function send(message, headers = {}) {
  let r;
  try {
    r = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(client ? { "x-iclare-client": client } : {}),
        ...headers,
      },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(180000),
    });
  } catch (e) {
    throw e.name === "TimeoutError" ? e : new Closed();
  }
  if (r.status === 401 || r.status === 403) throw new Closed();
  return r.status === 202 ? undefined : r.json();
}
const call = async (name, args) => {
  const r = await send({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });
  if (r.error) throw new ToolError(r.error.message);
  if (r.result.isError) throw new ToolError(r.result.content[0].text);
  return r.result.structuredContent;
};
async function serve() {
  const write = (m) => m && process.stdout.write(JSON.stringify(m) + "\n");
  const running = new Set();
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      write({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
      continue;
    }
    client = (
      message?.params?.clientInfo?.name ??
      message?.params?._meta?.["io.modelcontextprotocol/clientInfo"]?.name ??
      client
    )
      .replace(/[^\w .()-]/g, "")
      .slice(0, 40);
    const job = (async () => {
      // Greeting and tool list work even before the app is open.
      let allowed = levels;
      if (message?.method === "tools/list")
        try {
          const r = await send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
          const names = r.result.tools.map((t) => t.name);
          allowed = levels.filter((l) =>
            toolList.some((t) => t.level === l && names.includes(t.name)),
          );
        } catch {}
      write(
        await answer(message, {
          levels: allowed,
          call: (name, args) =>
            call(name, args).catch((e) => {
              throw e instanceof Closed
                ? new ToolError(closed)
                : e.name === "TimeoutError"
                  ? new ToolError(
                      "It took too long. Check recent_actions before repeating.",
                    )
                  : e;
            }),
        }),
      );
    })().finally(() => running.delete(job));
    running.add(job);
  }
  await Promise.all(running);
}
async function command([name, ...rest]) {
  if (["tools", "help", "--help", "-h"].includes(name)) {
    for (const t of toolList)
      console.log(
        t.name +
          "  " +
          Object.keys(t.inputSchema.properties)
            .map((k) => "--" + k)
            .join(" ") +
          "\n    " +
          t.description,
      );
    return;
  }
  const def = toolList.find((t) => t.name === name.replaceAll("-", "_"));
  if (!def) throw new ToolError("Unknown command. Try: tools");
  const args = {};
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i].replace(/^--/, "").replaceAll("-", "_");
    const schema = def.inputSchema.properties[key];
    if (!rest[i].startsWith("--") || !schema)
      throw new ToolError("Unknown option " + rest[i]);
    if (schema.type === "boolean") {
      args[key] = rest[i + 1] !== "false";
      if (["true", "false"].includes(rest[i + 1])) i++;
      continue;
    }
    const value = rest[++i];
    if (value === undefined) throw new ToolError(key + " needs a value");
    if (schema.type === "integer") args[key] = Number(value);
    else if (schema.type === "array")
      args[key] = [...(args[key] ?? []), ...value.split(",")];
    else args[key] = value;
  }
  client = "Terminal";
  console.log(JSON.stringify(await call(def.name, args), null, 2));
}
const words = process.argv.slice(2);
if (words.length)
  await command(words).catch((e) => {
    console.error(e instanceof Closed ? closed : e.message);
    process.exitCode = 1;
  });
else await serve();
