// The Cloudflare Access login of an SSH host, from the output of `ssh -G <host>`:
// { command, url } when its ProxyCommand is `cloudflared access ssh`, else null.
export function cloudflareAccess(config) {
  const value = (name) => new RegExp(`^${name} (.+)$`, "m").exec(config)?.[1].trim();
  const proxy = /^(?:exec )?(\S*cloudflared) access (?:ssh|tcp) (?:.* )?--hostname[ =](\S+)/.exec(value("proxycommand") ?? "");
  if (!proxy) return null;
  const host = proxy[2].replace("%h", () => value("hostname") ?? "");
  return /^[A-Za-z0-9.-]+$/.test(host) ? { command: proxy[1], url: `https://${host}` } : null;
}

// Logs in to Cloudflare Access when the host uses it. Returns the notification
// for a failed login, or null. cloudflared opens the browser only when its token
// has expired. This runs before ssh, because ssh's ConnectTimeout would stop a
// login that takes longer. `exec` is Herdr's, passed in so node can test this file.
export async function cloudflareLogin({ name, target }, exec) {
  const access = cloudflareAccess((await exec("ssh", ["-G", "--", target])).stdout);
  if (!access) return null;
  const r = await exec(access.command, ["access", "login", "--quiet", "--auto-close", access.url], { timeout: 300000 });
  if (r.code === 0) return null;
  return { title: `Cloudflare login for ${name} didn't finish`, body: r.stderr.trim().split("\n").pop() || `cloudflared stopped with code ${r.code}.`, level: "error" };
}
