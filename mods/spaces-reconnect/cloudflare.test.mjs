import test from "node:test";
import assert from "node:assert/strict";
import { cloudflareAccess, cloudflareLogin } from "./cloudflare.js";

const config = (proxy) => `user dev\nhostname box.example.com\nport 22\n${proxy ? `proxycommand ${proxy}\n` : ""}`;

test("finds the Access app of a cloudflared host", () => {
  assert.deepEqual(cloudflareAccess(config("/opt/homebrew/bin/cloudflared access ssh --hostname %h")),
    { command: "/opt/homebrew/bin/cloudflared", url: "https://box.example.com" });
});

test("uses a hostname written in the ProxyCommand", () => {
  assert.equal(cloudflareAccess(config("cloudflared access ssh --loglevel error --hostname=ssh.example.com")).url, "https://ssh.example.com");
});

test("reads quoted arguments", () => {
  const box = { command: "cloudflared", url: "https://box.example.com" };
  assert.deepEqual(cloudflareAccess(config('cloudflared access ssh --hostname "%h"')), box);
  assert.deepEqual(cloudflareAccess(config("cloudflared access ssh --hostname='%h'")), box);
  assert.deepEqual(cloudflareAccess(config('cloudflared access ssh "--hostname=%h"')), box);
  assert.equal(cloudflareAccess(config('"/opt/my bin/cloudflared" access ssh --hostname "%h"')).command, "/opt/my bin/cloudflared");
});

test("ignores other hosts", () => {
  assert.equal(cloudflareAccess(config("/opt/homebrew/bin/tailscale nc %h %p")), null);
  assert.equal(cloudflareAccess(config(null)), null);
  assert.equal(cloudflareAccess(config("cloudflared access ssh")), null);
  assert.equal(cloudflareAccess(config("cloudflared access ssh --hostname")), null);
});

test("rejects a hostname that is not a plain host", () => {
  assert.equal(cloudflareAccess(config("cloudflared access ssh --hostname a.com/$(id)")), null);
});

// Herdr's exec: ssh -G answers with the config, cloudflared with `result`.
function fakeExec(proxy, result) {
  const calls = [];
  const exec = async (command, args) => {
    calls.push([command, ...args]);
    return command === "ssh" ? { code: 0, stdout: config(proxy), stderr: "" } : result;
  };
  return { exec, calls };
}
const box = { name: "box", target: "box" };

test("logs in with cloudflared and reports a failure", async () => {
  const ok = fakeExec("cloudflared access ssh --hostname %h", { code: 0, stdout: "", stderr: "" });
  assert.deepEqual(await cloudflareLogin(box, ok.exec), { opened: false, failed: null });
  assert.deepEqual(ok.calls[1], ["cloudflared", "access", "login", "--quiet", "--auto-close", "https://box.example.com"]);
  const bad = fakeExec("cloudflared access ssh --hostname %h", { code: 1, stdout: "", stderr: "first\nlogin failed\n" });
  assert.equal((await cloudflareLogin(box, bad.exec)).failed.body, "login failed");
});

test("runs no cloudflared for another host", async () => {
  const other = fakeExec(null);
  assert.deepEqual(await cloudflareLogin(box, other.exec), { opened: false, failed: null });
  assert.equal(other.calls.length, 1);
});
