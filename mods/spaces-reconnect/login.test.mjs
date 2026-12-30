// The order of the login steps in login.js, with a stand-in for the "herdr" module.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const herdr = "data:text/javascript," + encodeURIComponent(
  "export const exec = (...args) => globalThis.herdrExec(...args); export const notify = () => {};");
registerHooks({
  resolve: (name, context, next) => name === "herdr" ? { url: herdr, shortCircuit: true } : next(name, context),
});
const { login } = await import("./login.js");

const ok = { code: 0, stdout: "", stderr: "" };
const CLOUDFLARE = "hostname box.example.com\nproxycommand cloudflared access ssh --hostname %h\n";
const BROWSER = { ...ok, stderr: "A browser window should have opened at the following URL:\n\nhttps://example.com\n" };

// Runs login() and returns its notification and the steps it ran, in order.
async function run({ state = "unreachable", config = CLOUDFLARE, cloudflared = ok, ssh = ok, reconnect = ok } = {}) {
  const steps = [];
  globalThis.herdrExec = async (command, args) => {
    if (command === "ssh") return { ...ok, stdout: config };
    const step = command === "cloudflared" ? "cloudflared" : args[1].includes("hc machine login") ? "reconnect" : "ssh";
    steps.push(step);
    assert.ok(step === "cloudflared" || args.at(-1) === (step === "ssh" ? "box-target" : "box"));
    return { cloudflared, ssh, reconnect }[step];
  };
  return { notification: await login({ name: "box", target: "box-target", state }), steps };
}

test("logs in to Cloudflare, tests ssh, then reconnects", async () => {
  const r = await run({ state: "needs_login" });
  assert.deepEqual(r.steps, ["cloudflared", "ssh", "reconnect"]);
  assert.equal(r.notification, null);
});

test("stops after a failed Cloudflare login", async () => {
  const r = await run({ state: "needs_login", cloudflared: { ...ok, code: 1, stderr: "denied" } });
  assert.deepEqual(r.steps, ["cloudflared"]);
  assert.equal(r.notification.body, "denied");
});

test("doesn't reconnect after a failed ssh", async () => {
  const r = await run({ state: "needs_login", cloudflared: BROWSER, ssh: { ...ok, code: 255, stderr: "Permission denied" } });
  assert.deepEqual(r.steps, ["cloudflared", "ssh"]);
  assert.equal(r.notification.title, "Can't reach box");
});

test("reconnects only a machine that needs login", async () => {
  assert.deepEqual((await run()).steps, ["cloudflared", "ssh"]);
});

test("reports a failed reconnect", async () => {
  const r = await run({ state: "needs_login", reconnect: { ...ok, code: 1 } });
  assert.equal(r.notification.title, "Can't reconnect box");
});

test("says that no login was needed only when no login page opened", async () => {
  assert.equal((await run()).notification.title, "box needs no login");
  assert.equal((await run({ cloudflared: BROWSER })).notification, null);
  assert.equal((await run({ config: "hostname box\n", ssh: { ...ok, stdout: "opened\n" } })).notification, null);
});

test("runs no cloudflared for a Tailscale machine", async () => {
  assert.deepEqual((await run({ config: "hostname box\n" })).steps, ["ssh"]);
});
