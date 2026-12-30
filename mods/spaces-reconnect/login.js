// The ⟳ button of a machine: Cloudflare Access first, then ssh with Tailscale's
// login check, then Herdr's own reconnect.
import { exec, notify } from "herdr";
import { cloudflareLogin } from "./cloudflare.js";
import { sshLogin, loginResult } from "./tailscale.js";

// Machines with a login running now: a second click or key press waits for it.
export const loggingIn = new Set();

// `script` takes its command in another way on macOS than on Linux.
const RECONNECT = `
if [ "$(uname)" = Darwin ]; then exec script -q /dev/null hc machine login "$1"; fi
export HERDR_MACHINE="$1"
exec script -qec 'hc machine login "$HERDR_MACHINE"' /dev/null`;

// Logs in to one machine and returns the notification to show, or null.
export async function login(machine) {
  const { name, target, state } = machine;
  const access = await cloudflareLogin(machine, exec);
  if (access.failed) return access.failed;
  const r = await sshLogin(target);
  if (r.code !== 0) return loginResult(name, r);
  if (state !== "needs_login") return access.opened ? null : loginResult(name, r);
  // Herdr retries a needs_login machine only every 10 minutes. `hc machine login`
  // reconnects now, but wants a terminal: `script` gives it one. ssh connected
  // without a prompt above, so there is nothing to type.
  const again = await exec("sh", ["-c", RECONNECT, "sh", name], { timeout: 60000 });
  return again.code === 0 ? null : { title: `Can't reconnect ${name}`, body: `ssh works. Run: hc machine login ${name}`, level: "error" };
}

// Runs login() for one machine, once at a time. Redraws when it starts and ends.
export function openLogin(machine, cx) {
  const name = machine.name;
  if (loggingIn.has(name)) return;
  loggingIn.add(name);
  cx.notify();
  cx.spawn(async (cx) => {
    let n;
    try { n = await login(machine); }
    catch (e) { n = { title: `Can't log in to ${name}`, body: String(e?.message ?? e), level: "error" }; }
    loggingIn.delete(name);
    if (n) notify(n);
    cx.notify();
  });
}

// Machines the login button is for: saved over plain ssh, and not connected.
export const loginable = (machine) => machine && !machine.via && machine.target && machine.state !== "connected";
