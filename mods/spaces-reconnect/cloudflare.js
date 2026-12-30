// The Cloudflare Access login of an SSH host, from the output of `ssh -G <host>`:
// { command, url } when its ProxyCommand is `cloudflared access ssh`, else null.
export function cloudflareAccess(config) {
  const value = (name) => new RegExp(`^${name} (.+)$`, "m").exec(config)?.[1].trim() ?? "";
  // The arguments as the shell splits them; `ssh -G` keeps their quotes.
  const words = (value("proxycommand").match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []).map((word) => word.replace(/["']/g, ""));
  if (words[0] === "exec") words.shift();
  const [command = "", access, kind, ...args] = words;
  if (!command.endsWith("cloudflared") || access !== "access" || !["ssh", "tcp"].includes(kind)) return null;
  const at = args.findIndex((arg) => /^--hostname(=|$)/.test(arg));
  const name = args[at]?.includes("=") ? args[at].slice("--hostname=".length) : args[at + 1];
  const host = (at < 0 ? "" : name ?? "").replace("%h", () => value("hostname"));
  return /^[A-Za-z0-9.-]+$/.test(host) ? { command, url: `https://${host}` } : null;
}

// Logs in to Cloudflare Access when the host uses it. Returns { opened, failed }:
// whether a login page was opened, and the notification for a failed login.
// cloudflared opens the browser only when its token has expired, and then prints
// the page's URL. This runs before ssh, because ssh's ConnectTimeout would stop a
// login that takes longer. `exec` is Herdr's, passed in so node can test this file.
export async function cloudflareLogin({ name, target }, exec) {
  const access = cloudflareAccess((await exec("ssh", ["-G", "--", target])).stdout);
  if (!access) return { opened: false, failed: null };
  const r = await exec(access.command, ["access", "login", "--quiet", "--auto-close", access.url], { timeout: 300000 });
  const failed = r.code === 0 ? null
    : { title: `Cloudflare login for ${name} didn't finish`, body: r.stderr.trim().split("\n").pop() || `cloudflared stopped with code ${r.code}.`, level: "error" };
  return { opened: r.stderr.includes("following URL"), failed };
}
