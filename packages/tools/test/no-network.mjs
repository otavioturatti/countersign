/** Preloaded into a command under test: any network connection ends the process with code 97, so a command that ignores --help sends nothing. */
import net from "node:net";
import dns from "node:dns";
import { writeSync } from "node:fs";

const stop = (what) => {
  writeSync(2, `NETWORK: ${what}\n`);
  process.exit(97);
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (o !== null && typeof o === "object" && typeof o.path === "string" && o.port === undefined) return connect.apply(this, args); // a local pipe
  return stop("connect");
};
dns.lookup = () => stop("lookup");
