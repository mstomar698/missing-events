import { lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent } from "undici";

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

export const isPrivateAddress = (ip: string): boolean => blocked.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");

const allowPrivate = () => process.env.ALLOW_PRIVATE_TARGETS === "1";

const REFUSED = "Refused: the address is on a private network.";

/** Why a delivery URL cannot be used, or null if it can. */
export function urlProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Enter a full URL, starting with https://.";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "Only http and https addresses can receive events.";
  if (url.username || url.password) return "Leave the username and password out of the URL.";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!allowPrivate() && (host === "localhost" || (isIP(host) && isPrivateAddress(host)))) return REFUSED;
  return null;
}

// Checked at connection time too, so a public name cannot resolve to a private address.
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (!allowPrivate() && addresses.some((a) => isPrivateAddress(a.address))) {
      return callback(new Error(REFUSED), "");
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

export const outbound = new Agent({ connect: { lookup: guardedLookup } });
