import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";

// Manual connections must not turn the local gateway into a LAN or metadata proxy.
const reserved = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
])
  reserved.addSubnet(network, prefix);

export async function publicServer(host, resolve = lookup) {
  const results = await resolve(host, { all: true, family: 4 });
  if (!results.length || results.some(({ address }) => reserved.check(address)))
    throw Error("endpoint");
  return results[0].address;
}
