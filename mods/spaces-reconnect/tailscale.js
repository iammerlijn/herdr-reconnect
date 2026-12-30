import { exec } from "herdr";

// herdr-reconnect (github.com/iammerlijn/herdr-reconnect): asks ssh for the
// machine's Tailscale SSH check page and opens it in the browser. The target
// comes from `hc machine ls`; nothing is stored. BatchMode: ssh never prompts.
// Only a login.tailscale.com URL is opened. ssh keeps waiting until the login
// is done (at most 290 s); Herdr then reconnects by itself.
// Exit codes: 0 done, 3 the browser didn't open, 124 timed out, 127 a command
// is missing, else ssh's own. "opened" on stdout: the login page was opened.
const LOGIN = `
command -v ssh >/dev/null 2>&1 || { echo "ssh is not installed." >&2; exit 127; }
if command -v open >/dev/null 2>&1; then opener=open
elif command -v xdg-open >/dev/null 2>&1; then opener=xdg-open
else echo "open or xdg-open is not installed." >&2; exit 127; fi
{
  ssh -o BatchMode=yes -o ConnectTimeout=10 -- "$1" true 2>&1 &
  ssh=$!
  echo "@@ pid $ssh"
  (sleep 290; kill "$ssh") >/dev/null 2>&1 &
  watch=$!
  wait "$ssh"; code=$?
  kill "$watch" 2>/dev/null
  echo "@@ exit $code"
} | {
  opened=0; code=1; last=
  while IFS= read -r line; do
    case $line in
      "@@ pid "*) pid=\${line#"@@ pid "} ;;
      "@@ exit "*) code=\${line#"@@ exit "}; break ;;
      "# To authenticate, visit: https://login.tailscale.com/"*)
        url=\${line#"# To authenticate, visit: "}
        url=\${url%%[!A-Za-z0-9/:.]*}
        if [ "$opened" = 0 ]; then
          "$opener" "$url" >/dev/null 2>&1 || { kill "$pid" 2>/dev/null; echo "$opener could not open the login page." >&2; exit 3; }
          opened=1; echo opened
        fi ;;
      ?*) last=$line ;;
    esac
  done
  [ "$code" = 0 ] && exit 0
  [ "$code" = 143 ] && exit 124
  [ -n "$last" ] && echo "$last" >&2
  exit "$code"
}`;

// Connects with ssh, and opens the Tailscale login page when ssh asks for it.
// A host that doesn't use Tailscale never asks, so this also tests its ssh.
export const sshLogin = (target) => exec("sh", ["-c", LOGIN, "sh", target], { timeout: 300000 });

// The notification for what sshLogin() returned, or null.
export function loginResult(name, r) {
  const opened = r.stdout.includes("opened");
  const why = r.stderr.trim().split("\n")[0];
  if (r.code === 0) return opened ? null : { title: `${name} needs no login`, body: "ssh connected. Herdr connects again by itself.", level: "info" };
  if (r.code === 124) return { title: `Login for ${name} timed out`, body: "The login was not approved in 5 minutes. Click ⟳ to try again.", level: "warning" };
  if (r.code === 3 || r.code === 127) return { title: `Can't log in to ${name}`, body: why, level: "error" };
  return { title: opened ? `Login for ${name} didn't finish` : `Can't reach ${name}`, body: why || `ssh stopped with code ${r.code}.`, level: "error" };
}
