// A tiny MCP server over standard input and output, for the tests.
import { createInterface } from "node:readline";
const write = (m) => process.stdout.write(JSON.stringify(m) + "\n");
for await (const raw of createInterface({ input: process.stdin })) {
  const m = JSON.parse(raw);
  if (m.id === undefined || m.result) continue;
  const reply = (result) => write({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") {
    process.stdout.write("starting…\n");
    write({ jsonrpc: "2.0", id: "p1", method: "ping" });
    reply({
      protocolVersion: "2025-11-25",
      capabilities: { tools: {} },
      serverInfo: { name: "local", version: "1" },
    });
  } else if (m.method === "tools/list")
    reply({
      tools: [
        { name: "environment", description: "Lo que ve", inputSchema: {} },
      ],
    });
  else
    reply({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            notes: process.env.NOTES,
            iclare: Object.keys(process.env).filter((k) => /iclare/i.test(k)),
          }),
        },
      ],
    });
}
