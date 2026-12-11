import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  registerSchemesAsPrivileged: vi.fn(),
  handle: vi.fn(),
  app: { isPackaged: false },
}));
vi.mock("electron", () => ({ protocol: ipc, app: ipc.app }));

import * as renderer from "./main/renderer-protocol.js";
import { guardWebviewAttach, isAllowedWebviewUrl } from "./main/webview-security.js";

const serve = renderer.handleRendererRequest;
const install = renderer.installRendererProtocol;
const load = renderer.loadRendererWindow;
const fixture = mkdtempSync(join(tmpdir(), "align-renderer-protocol-"));
const root = join(fixture, "renderer");
const outside = join(fixture, "outside.js");
mkdirSync(join(root, "assets"), { recursive: true });
for (const [path, body] of Object.entries({
  "index.html": '<script src="./app.js"></script><main>Align</main>',
  "app.js": "export default 1",
  "app.css": "body{}",
  "assets/font.woff2": "font",
  "assets/image.png": "png",
  ".env": "SECRET=do-not-serve",
}))
  writeFileSync(join(root, path), body);
writeFileSync(outside, "outside");
const hasSymlink = process.platform !== "win32";
if (hasSymlink) symlinkSync(outside, join(root, "escape.js"));
afterAll(() => rmSync(fixture, { recursive: true, force: true }));

const request = (url: string, method = "GET") => ({ url, method }) as Request;
const expectStatus = async (url: string, status: number, method?: string) =>
  expect((await serve(request(url, method), root)).status).toBe(status);

it("serves only the registered renderer origin and safe development URLs", async () => {
  expect(ipc.registerSchemesAsPrivileged).toHaveBeenCalledOnce();
  expect(ipc.registerSchemesAsPrivileged.mock.calls[0]![0]).toEqual([
    {
      scheme: "align-app",
      privileges: { standard: true, secure: true, supportFetchAPI: true },
    },
  ]);
  expect(ipc.handle).not.toHaveBeenCalled();
  ipc.handle.mockImplementationOnce(() => {
    throw new Error("registration failed");
  });
  expect(() => install(root)).toThrow("registration failed");
  install(root);
  install(root);
  expect(ipc.handle.mock.calls.map(([scheme]) => scheme)).toEqual(["align-app", "align-app"]);
  const win = { loadURL: vi.fn(async () => undefined) };
  load(win, true, "data:text/html,UNTRUSTED_RENDERER");
  load(win, false, "http://127.0.0.1:5173");
  load(win, false, "https://localhost:5173/dev");
  load(win, false, "http://[::1]:5173/dev");
  for (const unsafe of [
    "https://example.com/remote",
    "data:text/html,UNTRUSTED_RENDERER",
    "file:///tmp/untrusted.html",
    "http://user:password@localhost:5173",
  ])
    expect(() => load(win, false, unsafe)).toThrow();
  expect(win.loadURL.mock.calls).toEqual([
    [renderer.RENDERER_URL],
    ["http://127.0.0.1:5173"],
    ["https://localhost:5173/dev"],
    ["http://[::1]:5173/dev"],
  ]);
  for (const [path, mime] of Object.entries({
    "index.html": "text/html; charset=utf-8",
    "app.js": "text/javascript; charset=utf-8",
    "app.css": "text/css; charset=utf-8",
    "assets/font.woff2": "font/woff2",
    "assets/image.png": "image/png",
  })) {
    const response = await serve(request(`align-app://app/${path}`), root);
    expect([response.status, response.headers.get("content-type")]).toEqual([200, mime]);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  }
  const index = await serve(request("align-app://app/"), root);
  expect(await index.text()).toContain("Align");
  const head = await serve(request("align-app://app/app.js", "HEAD"), root);
  expect(head.status).toBe(200);
  expect(await head.text()).toBe("");
  expect(head.headers.get("content-length")).toBe("16");

  await expectStatus("not a URL", 400);
  await expectStatus("align-app://app/%zz", 400);
  for (const authority of ["evil", "user@app", "app:42"])
    await expectStatus(`align-app://${authority}/index.html`, 403);
  const forbiddenPaths = ["../outside", "%2e%2e/outside", "./index.html", "/index.html"];
  forbiddenPaths.push("a%2fb", "a\\b", "a%5cb", "a%00b", "assets", ".env");
  if (hasSymlink) forbiddenPaths.push("escape.js");
  for (const path of forbiddenPaths) await expectStatus(`align-app://app/${path}`, 403);
  await expectStatus("align-app://app/missing.js", 404);
  await expectStatus("align-app://app/index.html", 405, "POST");
});

it("serves sandboxed personal apps with CSP, blocks traversal, and hardens webviews", async () => {
  const appsRoot = join(fixture, "apps");
  mkdirSync(join(appsRoot, "radar"), { recursive: true });
  writeFileSync(join(appsRoot, "radar", "index.html"), "<main>Radar</main>");
  writeFileSync(join(appsRoot, "radar", ".secret"), "nope");
  if (hasSymlink) symlinkSync(outside, join(appsRoot, "radar", "escape.js"));

  for (const url of [
    "align-app://radar/index.html",
    "align-app://apps/radar/index.html",
    "align-app://radar/",
  ]) {
    const res = await serve(request(url), root, appsRoot);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe(renderer.PERSONAL_APP_CSP);
    expect(await res.text()).toContain("Radar");
  }
  for (const bad of [
    "align-app://radar/../outside.js",
    "align-app://apps/radar/%2e%2e/outside.js",
    "align-app://radar/.secret",
    ...(hasSymlink ? ["align-app://radar/escape.js"] : []),
  ]) {
    expect((await serve(request(bad), root, appsRoot)).status).toBe(403);
  }

  expect(isAllowedWebviewUrl("https://docs.example.com/spec")).toBe(true);
  expect(isAllowedWebviewUrl("align-app://radar/index.html")).toBe(true);
  expect(isAllowedWebviewUrl("file:///etc/passwd")).toBe(false);
  expect(isAllowedWebviewUrl("javascript:alert(1)")).toBe(false);

  const preventDefault = vi.fn();
  const prefs: Electron.WebPreferences = { preload: "/evil.js", nodeIntegration: true };
  guardWebviewAttach({ preventDefault }, prefs, { src: "file:///etc/passwd" });
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(prefs.preload).toBeUndefined();
  expect(prefs.nodeIntegration).toBe(false);
  expect(prefs.contextIsolation).toBe(true);
});
