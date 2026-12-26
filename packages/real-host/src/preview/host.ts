import type {
  ContextResource,
  PreviewCloseReceipt,
  PreviewSession,
  PreviewSourceBinding,
  PreviewStatus,
} from "@align/contracts";
import { randomBytes } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  relative as relativePath,
  resolve,
  sep,
} from "node:path";

import { errorPage, instrumentHtml } from "./page.js";
import { PreviewLeaseBook, type PreviewLeaseSnapshot, type PreviewReservation } from "./leases.js";
import type { PreviewValidation } from "./source.js";
import { startDevServer, type DevServerArtifact } from "./dev-server.js";
import type { ProcessRegistry } from "../runtime/types.js";
import { importChunk } from "../work/lazy-chunk.js";

type ComponentBuilder = typeof import("./component.js").buildComponentPreview;
type DevServerStarter = typeof startDevServer;

export interface PreviewHostOptions {
  readonly buildComponent?: ComponentBuilder;
  readonly startDevServer?: DevServerStarter;
  readonly processes?: ProcessRegistry;
}

interface PendingOpen {
  readonly controller: AbortController;
  readonly done: Promise<void>;
}

interface ServedSession {
  readonly session: PreviewSession;
  readonly root: string;
  readonly validate: () => Promise<PreviewValidation>;
  current: PreviewStatus;
  closing: boolean;
  inFlight: number;
  drained: (() => void) | null;
  readonly dispose: () => Promise<void>;
  readonly devServer?: DevServerArtifact;
}

export interface PreviewUsageSnapshot extends PreviewLeaseSnapshot {
  readonly status: "pending" | PreviewStatus["status"];
  readonly source?: PreviewSession["source"];
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "manifest-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

const MIME: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const token = () => randomBytes(24).toString("base64url");
const inside = (root: string, path: string) => path === root || path.startsWith(`${root}${sep}`);

function runnableSource(resource: ContextResource) {
  const extension = extname(resource.path).toLowerCase();
  if (
    extension !== ".html" &&
    !(resource.preview?.kind === "component" && (extension === ".ts" || extension === ".tsx")) &&
    !(resource.preview?.kind === "dev-server" && extension === ".json")
  )
    throw new Error("This source has no runnable HTML or registered component entry");
  if (isAbsolute(resource.path) || resource.path.split(/[\\/]/).includes(".."))
    throw new Error("Preview entry must be a project-relative path");
  return resource;
}

/** Read-only loopback host for registered pages. It has no Host token or project write surface. */
export class PreviewHost {
  readonly #sessions = new Map<string, ServedSession>();
  readonly #closing = new Map<string, Promise<PreviewCloseReceipt>>();
  readonly #closingSessions = new Map<string, ServedSession>();
  readonly #ended = new Map<string, PreviewStatus>();
  readonly #leases = new PreviewLeaseBook();
  readonly #opening = new Set<PendingOpen>();
  readonly #buildComponent: ComponentBuilder | undefined;
  readonly #startDevServer: DevServerStarter;
  readonly #processes: ProcessRegistry | undefined;
  #server: Server | null = null;
  #serverFailure: string | null = null;
  #listenPromise: Promise<void> | null = null;
  #origin = "";
  #disposed = false;

  constructor(options: PreviewHostOptions = {}) {
    this.#buildComponent = options.buildComponent;
    this.#startDevServer = options.startDevServer ?? startDevServer;
    this.#processes = options.processes;
  }

  reserve(workspaceId: string | null, workspacePath: string): PreviewReservation {
    if (this.#disposed) throw new Error("预览宿主已经退出。");
    return this.#leases.reserve(workspaceId, workspacePath);
  }

  cancelReservation(reservation: PreviewReservation): void {
    this.#leases.releaseReservation(reservation);
  }

  leasedWorkspacePaths(): readonly string[] {
    return this.#leases.leasedWorkspacePaths();
  }

  isWorkspaceLeased(path: string): boolean {
    return this.#leases.isLeased(path);
  }

  leaseSnapshots(): readonly PreviewUsageSnapshot[] {
    return Object.freeze(
      this.#leases.snapshots().map((lease) => {
        const served = lease.sessionId
          ? (this.#sessions.get(lease.sessionId) ?? this.#closingSessions.get(lease.sessionId))
          : undefined;
        return Object.freeze({
          ...lease,
          status:
            lease.state === "pending" ? ("pending" as const) : (served?.current.status ?? "failed"),
          ...(served ? { source: served.session.source } : {}),
        });
      }),
    );
  }

  withCleanupGuard<T>(action: (isLeased: (path: string) => boolean) => Promise<T>): Promise<T> {
    return this.#leases.withCleanupGuard(action);
  }

  async openReserved(
    reservation: PreviewReservation,
    resource: ContextResource,
    binding: PreviewSourceBinding,
    validate: () => Promise<PreviewValidation>,
  ): Promise<PreviewSession> {
    const controller = new AbortController();
    let finish!: () => void;
    const pending: PendingOpen = {
      controller,
      done: new Promise<void>((resolve) => (finish = resolve)),
    };
    this.#opening.add(pending);
    try {
      return await this.#openReserved(reservation, resource, binding, validate, controller.signal);
    } catch (error) {
      this.#leases.releaseReservation(reservation);
      throw error;
    } finally {
      this.#opening.delete(pending);
      finish();
    }
  }

  async #openReserved(
    reservation: PreviewReservation,
    resource: ContextResource,
    binding: PreviewSourceBinding,
    validate: () => Promise<PreviewValidation>,
    signal: AbortSignal,
  ): Promise<PreviewSession> {
    this.#assertOpen();
    runnableSource(resource);
    const repo = await realpath(reservation.workspacePath);
    this.#assertOpen();
    const sourceEntry = await realpath(resolve(repo, resource.path));
    if (!inside(repo, sourceEntry) || !(await stat(sourceEntry)).isFile())
      throw new Error("Preview entry is outside the project or is not a file");
    const initial = await validate();
    this.#assertOpen();
    if (initial.status !== "ready")
      throw new Error(initial.reason ?? "Preview source changed before it could open");
    let artifact: import("./component.js").ComponentArtifact | null = null;
    let devServer: DevServerArtifact | null = null;
    try {
      if (resource.preview?.kind === "component") {
        const buildComponent =
          this.#buildComponent ??
          (await importChunk(() => import("./component.js"))).buildComponentPreview;
        signal.throwIfAborted();
        artifact = await buildComponent(repo, resource, signal);
        signal.throwIfAborted();
        const current = await validate();
        this.#assertOpen();
        if (current.status !== "ready")
          throw new Error(current.reason ?? "Preview source changed while the component built");
      }
      if (resource.preview?.kind === "dev-server") {
        signal.throwIfAborted();
        devServer = await this.#startDevServer(
          repo,
          resource,
          this.#processes ? { processes: this.#processes } : {},
          signal,
        );
        signal.throwIfAborted();
        const current = await validate();
        this.#assertOpen();
        if (current.status !== "ready")
          throw new Error(current.reason ?? "Preview source changed while the dev server started");
      }
      await this.#listen();
      this.#assertOpen();
    } catch (error) {
      await artifact?.dispose();
      await devServer?.dispose();
      throw error;
    }
    const entry = artifact?.entry ?? sourceEntry;
    const root = artifact?.root ?? (await realpath(dirname(entry)));
    const id = token();
    const channel = token();
    let servedRef: ServedSession | null = null;
    let devUrl: string | null = null;
    try {
      devUrl = devServer
        ? await devServer.openProxy(id, channel, async () =>
            servedRef
              ? this.#validate(servedRef)
              : { status: "failed", reason: "预览会话尚未就绪。" },
          )
        : null;
    } catch (error) {
      await devServer?.dispose();
      throw error;
    }
    const session: PreviewSession = {
      id,
      channel,
      url: devUrl ?? `${this.#origin}/preview/${id}/${encodeURIComponent(basename(entry))}`,
      source: {
        resourceId: resource.id,
        title: resource.title,
        path: resource.path,
        kind: resource.kind,
        binding,
      },
      permissions: {
        scripts: true,
        projectFiles: devServer
          ? "dev-server-output"
          : artifact
            ? "bundled-output"
            : "entry-directory",
        network: "external-subresources-blocked",
        navigation: "local-or-exit",
        managementBridge: "blocked",
      },
      status: "ready",
      runtime: devServer
        ? {
            kind: "dev-server",
            runner: resource.preview!.kind === "dev-server" ? resource.preview!.runner : "pnpm",
            script: resource.preview!.kind === "dev-server" ? resource.preview!.script : "dev",
            readyAt: devServer.readyAt,
            logs: devServer.logs(),
          }
        : artifact
          ? { kind: "component-bundle", compiler: "esbuild", builtAt: artifact.builtAt }
          : { kind: "static-html" },
    };
    const served: ServedSession = {
      session,
      root,
      validate,
      current: { id, status: "ready", checkedAt: new Date().toISOString(), source: session.source },
      closing: false,
      inFlight: 0,
      drained: null,
      dispose: devServer?.dispose ?? artifact?.dispose ?? (async () => undefined),
      ...(devServer ? { devServer } : {}),
    };
    servedRef = served;
    this.#sessions.set(id, served);
    try {
      this.#leases.activate(reservation, id);
    } catch (error) {
      this.#sessions.delete(id);
      await served.dispose();
      throw error;
    }
    return session;
  }

  async close(sessionId: string): Promise<PreviewCloseReceipt> {
    const pending = this.#closing.get(sessionId);
    if (pending) {
      await pending;
      return { id: sessionId, status: "already_closed" };
    }
    const served = this.#sessions.get(sessionId) ?? this.#closingSessions.get(sessionId);
    if (!served) return { id: sessionId, status: "already_closed" };
    served.closing = true;
    served.current = {
      id: sessionId,
      status: "failed",
      checkedAt: new Date().toISOString(),
      reason: "预览正在退出，工作区释放尚未确认。",
      source: served.session.source,
    };
    this.#closingSessions.set(sessionId, served);
    this.#sessions.delete(sessionId);
    const closing = (async (): Promise<PreviewCloseReceipt> => {
      if (served.inFlight)
        await new Promise<void>((resolve) => {
          served.drained = resolve;
        });
      try {
        await served.dispose();
      } catch (error) {
        served.current = {
          id: sessionId,
          status: "failed",
          checkedAt: new Date().toISOString(),
          reason: `预览临时输出释放失败：${error instanceof Error ? error.message : String(error)}`,
          source: served.session.source,
        };
        throw error;
      }
      this.#leases.releaseSession(sessionId);
      this.#remember({
        id: sessionId,
        status: "exited",
        checkedAt: new Date().toISOString(),
        source: served.session.source,
      });
      this.#closingSessions.delete(sessionId);
      return { id: sessionId, status: "closed" };
    })();
    this.#closing.set(sessionId, closing);
    try {
      return await closing;
    } finally {
      this.#closing.delete(sessionId);
    }
  }

  async status(sessionId: string): Promise<PreviewStatus> {
    const hold = this.#hold(sessionId);
    if (!hold) {
      const closing = this.#closingSessions.get(sessionId);
      return (
        this.#ended.get(sessionId) ??
        (this.#closing.has(sessionId) || closing
          ? {
              ...closing?.current,
              id: sessionId,
              status: "failed" as const,
              checkedAt: new Date().toISOString(),
              reason: closing?.current.reason ?? "预览正在退出，工作区释放尚未确认。",
              ...(closing ? { source: closing.session.source } : {}),
            }
          : {
              id: sessionId,
              status: "unknown",
              checkedAt: new Date().toISOString(),
            })
      );
    }
    try {
      return await this.#validate(hold.served);
    } finally {
      hold.release();
    }
  }

  async dispose(): Promise<void> {
    this.#disposed = true;
    const opening = [...this.#opening];
    for (const pending of opening) pending.controller.abort(new Error("预览宿主已经退出。"));
    await Promise.allSettled(opening.map((pending) => pending.done));
    await this.#listenPromise;
    const closingIds = new Set([...this.#sessions.keys(), ...this.#closingSessions.keys()]);
    const closing = [
      ...this.#closing.values(),
      ...[...closingIds].filter((id) => !this.#closing.has(id)).map((id) => this.close(id)),
    ];
    const server = this.#server;
    this.#server = null;
    this.#serverFailure = null;
    this.#origin = "";
    if (server) {
      server.closeIdleConnections();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
    await Promise.all(closing);
    this.#sessions.clear();
    this.#closingSessions.clear();
    this.#leases.clear();
    this.#ended.clear();
  }

  async #listen(): Promise<void> {
    this.#assertOpen();
    if (this.#serverFailure) {
      if (this.#sessions.size || this.#closing.size) throw new Error(this.#serverFailure);
      const failed = this.#server;
      this.#server = null;
      this.#origin = "";
      this.#serverFailure = null;
      if (failed?.listening)
        await new Promise<void>((done) => {
          failed.closeAllConnections();
          failed.close(() => done());
        });
    }
    if (this.#server?.listening) return;
    if (this.#server && (this.#sessions.size || this.#closing.size)) {
      this.#serverFailure = "预览服务端口已经失效。";
      throw new Error(this.#serverFailure);
    }
    this.#server = null;
    if (this.#listenPromise) return this.#listenPromise;
    this.#listenPromise = this.#startServer();
    try {
      await this.#listenPromise;
    } finally {
      this.#listenPromise = null;
    }
  }

  async #startServer(): Promise<void> {
    const server = createServer((request, response) => void this.#serve(request, response));
    await new Promise<void>((done, fail) => {
      server.once("error", fail);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", fail);
        done();
      });
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Preview host did not bind a port");
    this.#server = server;
    this.#serverFailure = null;
    this.#origin = `http://127.0.0.1:${address.port}`;
    server.on("error", (error) => {
      if (this.#server === server) this.#serverFailure = error.message;
    });
    server.on("close", () => {
      if (this.#server === server) this.#serverFailure = "预览服务端口已经失效。";
    });
  }

  async #serve(request: IncomingMessage, response: import("node:http").ServerResponse) {
    const { method, url: urlValue } = request;
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Content-Security-Policy", CSP);
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (method !== "GET" && method !== "HEAD")
      return void this.#end(response, 405, "Method not allowed");
    const parsed = new URL(urlValue ?? "/", this.#origin || "http://127.0.0.1");
    const match = /^\/preview\/([^/]+)\/(.*)$/.exec(parsed.pathname);
    const hold = match ? this.#hold(match[1]!) : null;
    if (!match || !hold) return void this.#end(response, 410, "Preview has exited");
    const { served } = hold;
    try {
      const runtime = await this.#validate(served);
      if (!this.#active(served)) return void this.#end(response, 410, "Preview has exited");
      if (runtime.status !== "ready") {
        response.statusCode = 409;
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        return void response.end(
          method === "HEAD"
            ? undefined
            : errorPage(
                runtime.reason ?? "Preview source is no longer current",
                served.session.channel,
              ),
        );
      }
      let relative: string;
      try {
        relative = decodeURIComponent(match[2]!);
      } catch {
        return void this.#end(response, 400, "Invalid resource path");
      }
      if (relative.includes("\\") || relative.split("/").includes("..") || isAbsolute(relative))
        return void this.#end(response, 403, "Resource is outside the preview entry directory");
      if (relative.split("/").some((segment) => !segment || segment.startsWith(".")))
        return void this.#end(response, 403, "Hidden preview resources are not available");
      if (request.headers["sec-fetch-dest"] === "empty")
        return void this.#end(response, 403, "Programmatic project file reads are not available");
      const requestedExtension = extname(relative).toLowerCase();
      if (!(requestedExtension in MIME))
        return void this.#end(response, 415, "This preview resource type is not available");
      try {
        const requested = await realpath(resolve(served.root, relative));
        if (!this.#active(served)) return void this.#end(response, 410, "Preview has exited");
        if (!inside(served.root, requested) || !(await stat(requested)).isFile())
          throw new Error("Resource is outside the preview entry directory");
        if (!this.#active(served)) return void this.#end(response, 410, "Preview has exited");
        const targetRelative = relativePath(served.root, requested);
        if (targetRelative.split(sep).some((segment) => !segment || segment.startsWith(".")))
          throw new Error("Hidden preview resources are not available");
        const extension = extname(requested).toLowerCase();
        const contentType = MIME[extension];
        if (!contentType || contentType !== MIME[requestedExtension])
          throw new Error("Preview resource type does not match its target");
        const data = await readFile(requested);
        if (!this.#active(served)) return void this.#end(response, 410, "Preview has exited");
        response.statusCode = 200;
        response.setHeader("Content-Type", contentType);
        if (method === "HEAD") return void response.end();
        if (extension === ".html")
          return void response.end(instrumentHtml(data.toString("utf8"), served.session.channel));
        response.end(data);
      } catch {
        response.statusCode = 404;
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(
          method === "HEAD" ? undefined : errorPage("Resource unavailable", served.session.channel),
        );
      }
    } finally {
      hold.release();
    }
  }

  #hold(sessionId: string): { served: ServedSession; release: () => void } | null {
    const served = this.#sessions.get(sessionId);
    if (!served || served.closing) return null;
    served.inFlight += 1;
    let held = true;
    return {
      served,
      release: () => {
        if (!held) return;
        held = false;
        served.inFlight -= 1;
        if (!served.inFlight && served.drained) {
          const drained = served.drained;
          served.drained = null;
          drained();
        }
      },
    };
  }

  #active(served: ServedSession): boolean {
    return !served.closing && this.#sessions.get(served.session.id) === served;
  }

  async #validate(served: ServedSession): Promise<PreviewStatus> {
    if (served.current.status !== "ready") return served.current;
    let validation: PreviewValidation;
    try {
      validation =
        this.#server?.listening && !this.#serverFailure
          ? await served.validate()
          : { status: "failed", reason: this.#serverFailure ?? "预览服务端口已经失效。" };
      if (validation.status === "ready" && served.devServer) {
        const health = served.devServer.health();
        if (health.status !== "ready") validation = health;
      }
    } catch (error) {
      validation = {
        status: "failed",
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    if (!this.#active(served))
      return {
        id: served.session.id,
        status: "exited",
        checkedAt: new Date().toISOString(),
        source: served.session.source,
      };
    if (served.current.status !== "ready") return served.current;
    served.current = {
      id: served.session.id,
      status: validation.status,
      checkedAt: new Date().toISOString(),
      ...(validation.reason ? { reason: validation.reason } : {}),
      source: served.session.source,
      ...(served.devServer ? { logs: served.devServer.logs() } : {}),
    };
    return served.current;
  }

  #remember(status: PreviewStatus): void {
    this.#ended.set(status.id, status);
    while (this.#ended.size > 128) this.#ended.delete(this.#ended.keys().next().value!);
  }

  #assertOpen(): void {
    if (this.#disposed) throw new Error("预览宿主已经退出。");
  }

  #end(response: import("node:http").ServerResponse, status: number, message: string) {
    response.statusCode = status;
    response.setHeader("Content-Type", "text/plain; charset=utf-8");
    response.end(message);
  }
}
