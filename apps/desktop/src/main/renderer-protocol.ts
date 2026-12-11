import { protocol } from "electron";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";

export const RENDERER_SCHEME = "align-app";
export const RENDERER_URL = `${RENDERER_SCHEME}://app/index.html`;

export const PERSONAL_APP_CSP =
  "default-src 'self' align-app:; script-src 'self' 'unsafe-inline' align-app:; style-src 'self' 'unsafe-inline' align-app:; img-src 'self' data: blob: https: http: align-app:; font-src 'self' data: align-app:; connect-src 'self' https: http: ws://localhost:* ws://127.0.0.1:*; object-src 'none'; base-uri 'none'; frame-ancestors 'self' align-app: http://localhost:* http://127.0.0.1:* https://localhost:*";

protocol.registerSchemesAsPrivileged([
  {
    scheme: RENDERER_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

const MIME = new Map<string, string>([
  [".css", "text/css; charset=utf-8"],
  [".gif", "image/gif"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".map", "application/json; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml; charset=utf-8"],
  [".ttf", "font/ttf"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
]);

const APP_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const errorResponse = (status: number): Response =>
  new Response(null, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });

function contained(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`));
}

type ParsedAlignAppRequest =
  | { readonly status: number; readonly target?: undefined }
  | {
      readonly status: 200;
      readonly target: { readonly kind: "renderer"; readonly parts: string[] };
    }
  | {
      readonly status: 200;
      readonly target: {
        readonly kind: "personal-app";
        readonly appId: string;
        readonly parts: string[];
      };
    };

function validSegment(part: string): boolean {
  return (
    Boolean(part) &&
    !part.startsWith(".") &&
    part !== "." &&
    part !== ".." &&
    !part.includes("/") &&
    !part.includes("\\") &&
    !part.includes("\0")
  );
}

function parseAlignAppUrl(value: string, allowPersonalApps: boolean): ParsedAlignAppRequest {
  try {
    const url = new URL(value);
    if (url.protocol !== `${RENDERER_SCHEME}:`) return { status: 403 };
    const prefix = `${RENDERER_SCHEME}://`;
    if (!value.startsWith(prefix)) return { status: 403 };
    const rest = value.slice(prefix.length);
    const boundary = rest.search(/[/?#]/);
    const authority = boundary < 0 ? rest : rest.slice(0, boundary);
    if (!authority || url.username || url.password || url.port) return { status: 403 };

    const rawPath =
      boundary < 0 || rest[boundary] !== "/" ? "/" : rest.slice(boundary).split(/[?#]/, 1)[0]!;
    const rawParts =
      rawPath === "/"
        ? []
        : rawPath
            .slice(1)
            .split("/")
            .map((part) => decodeURIComponent(part));

    if (rawParts.some((part) => !validSegment(part))) return { status: 403 };

    if (authority === "app") {
      return {
        status: 200,
        target: { kind: "renderer", parts: rawParts.length > 0 ? rawParts : ["index.html"] },
      };
    }

    if (!allowPersonalApps) return { status: 403 };

    if (authority === "apps" || authority === "sandbox") {
      const appId = rawParts[0];
      if (!appId || !APP_ID_PATTERN.test(appId)) return { status: 403 };
      const restParts = rawParts.slice(1);
      return {
        status: 200,
        target: {
          kind: "personal-app",
          appId,
          parts: restParts.length > 0 ? restParts : ["index.html"],
        },
      };
    }

    if (!APP_ID_PATTERN.test(authority)) return { status: 403 };
    return {
      status: 200,
      target: {
        kind: "personal-app",
        appId: authority,
        parts: rawParts.length > 0 ? rawParts : ["index.html"],
      },
    };
  } catch {
    return { status: 400 };
  }
}

function filesystemStatus(error: unknown): number {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === "ENOENT" || code === "ENOTDIR" ? 404 : 403;
}

async function serveContainedFile(
  method: string,
  baseRoot: string,
  parts: readonly string[],
  extraHeaders?: Readonly<Record<string, string>>,
  outerRoot?: string,
): Promise<Response> {
  const resolvedBase = resolve(baseRoot);
  if (outerRoot && !contained(resolve(outerRoot), resolvedBase)) return errorResponse(403);
  const candidate = resolve(resolvedBase, ...parts);
  if (!contained(resolvedBase, candidate)) return errorResponse(403);

  let realBase: string;
  let realFile: string;
  try {
    if (outerRoot) {
      const realOuter = await realpath(outerRoot);
      await lstat(resolvedBase);
      realBase = await realpath(resolvedBase);
      if (!contained(realOuter, realBase)) return errorResponse(403);
    } else {
      realBase = await realpath(resolvedBase);
    }
    await lstat(candidate);
    realFile = await realpath(candidate);
  } catch (error) {
    return errorResponse(filesystemStatus(error));
  }
  if (!contained(realBase, realFile)) return errorResponse(403);

  let handle;
  try {
    handle = await open(realFile, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stats = await handle.stat();
    if (!stats.isFile()) return errorResponse(403);
    const contentType = MIME.get(extname(realFile).toLowerCase());
    if (!contentType) return errorResponse(403);
    const headers: Record<string, string> = {
      "Cache-Control": "no-store",
      "Content-Length": String(stats.size),
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    };
    if (method === "HEAD") return new Response(null, { status: 200, headers });
    return new Response(await handle.readFile(), { status: 200, headers });
  } catch (error) {
    return errorResponse(filesystemStatus(error));
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/**
 * Serves packaged renderer files (`align-app://app/...`) and sandboxed Personal
 * Apps (`align-app://<appId>/...` or `align-app://apps/<appId>/...`) with strict
 * path-traversal and symlink containment plus CSP headers.
 */
export async function handleRendererRequest(
  request: Request,
  rendererRoot: string,
  appsRoot?: string | (() => string),
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return errorResponse(405);
  const resolvedAppsRoot = typeof appsRoot === "function" ? appsRoot() : appsRoot;
  const parsed = parseAlignAppUrl(request.url, Boolean(resolvedAppsRoot));
  if (!parsed.target) return errorResponse(parsed.status);

  if (parsed.target.kind === "renderer") {
    return serveContainedFile(request.method, rendererRoot, parsed.target.parts);
  }

  if (!resolvedAppsRoot) return errorResponse(403);
  const appDir = join(resolvedAppsRoot, parsed.target.appId);
  return serveContainedFile(
    request.method,
    appDir,
    parsed.target.parts,
    {
      "Content-Security-Policy": PERSONAL_APP_CSP,
      "Cross-Origin-Resource-Policy": "same-site",
    },
    resolvedAppsRoot,
  );
}

let installed = false;

/** Installs the `align-app://` scheme handler once, after Electron is ready. */
export function installRendererProtocol(
  rendererRoot = join(import.meta.dirname, "../renderer"),
  appsRoot?: string | (() => string),
): void {
  if (installed) return;
  protocol.handle(RENDERER_SCHEME, (request) =>
    handleRendererRequest(request, rendererRoot, appsRoot),
  );
  installed = true;
}

function developmentRendererUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const loopback =
      url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (
      (url.protocol === "http:" || url.protocol === "https:") &&
      loopback &&
      !url.username &&
      !url.password
    )
      return value;
  } catch {
    // The same generic error below avoids reflecting credential-bearing input.
  }
  throw new Error("Development renderer URL must be credential-free loopback HTTP(S)");
}

/** Only unpackaged electron-vite may replace the application renderer URL. */
export function loadRendererWindow(
  win: Pick<Electron.BrowserWindow, "loadURL">,
  packaged: boolean,
  developmentUrl: string | undefined,
): void {
  void win.loadURL(
    packaged ? RENDERER_URL : (developmentRendererUrl(developmentUrl) ?? RENDERER_URL),
  );
}
