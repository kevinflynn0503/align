import { HOST_METHOD_SET, type Change, type Host, type TimelineEvent } from "@align/contracts";

/** Development-only authenticated HTTP/SSE client; the shipped renderer uses IPC. */
const ABSENT = new Set<PropertyKey>([
  "pickDirectory",
  "pickSkillArchive",
  "pickPdfMaterial",
  "openProjectWindow",
  "onConnectionChange",
  "connectionState",
]);

class StreamResponseError extends Error {
  constructor(readonly status: number) {
    super(`Host stream: ${status}`);
  }
}

export function createHttpHost(base: string, capability: string | (() => string)): Host {
  if (!import.meta.env.DEV)
    throw new Error("The browser Host bridge is available only in development");
  const readCapability = typeof capability === "function" ? capability : () => capability;
  const url = new URL(base);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !readCapability()
  )
    throw new Error("A loopback Host URL and development capability are required");
  const origin = url.origin;
  const authHeaders = () => ({ authorization: `Bearer ${readCapability()}` });
  const call = async (method: string, args: unknown[]) => {
    let end = args.length;
    while (end > 0 && args[end - 1] === undefined) end -= 1;
    const response = await fetch(`${origin}/call`, {
      method: "POST",
      headers: { ...authHeaders(), "content-type": "application/json" },
      body: JSON.stringify({ method, args: args.slice(0, end) }),
    });
    const body = (await response.json()) as { result?: unknown; error?: string };
    if (!response.ok || body.error) throw new Error(body.error ?? `${method}: ${response.status}`);
    return body.result;
  };

  // fetch carries the capability in a header, unlike EventSource query credentials.
  const consume = async (
    path: string,
    signal: AbortSignal,
    receive: (event: string, data: unknown) => boolean,
  ) => {
    const response = await fetch(`${origin}${path}`, { headers: authHeaders(), signal });
    if (!response.ok || !response.body) throw new StreamResponseError(response.status);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error("Host stream ended without a completion receipt");
        buffer += decoder.decode(value, { stream: true });
        let boundary: number;
        while ((boundary = buffer.indexOf("\n\n")) >= 0) {
          const fields = buffer.slice(0, boundary).split("\n");
          buffer = buffer.slice(boundary + 2);
          const event = fields
            .find((line) => line.startsWith("event:"))
            ?.slice(6)
            .trim();
          const data = fields
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim())
            .join("\n");
          if (event && data && !receive(event, JSON.parse(data))) return;
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  };

  const subscribe: Host["subscribe"] = (listener) => {
    const controller = new AbortController();
    void (async () => {
      let backoff = 250;
      while (!controller.signal.aborted) {
        try {
          await consume("/changes", controller.signal, (event, data) => {
            if (controller.signal.aborted) return false;
            backoff = 250;
            if (event === "change") listener(data as Change);
            return true;
          });
        } catch (error) {
          if (controller.signal.aborted) return;
          if (error instanceof StreamResponseError && error.status >= 400 && error.status < 500) {
            console.error(
              "Host change subscription rejected; reconnect with a valid capability",
              error,
            );
            return;
          }
        }
        await new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            controller.signal.removeEventListener("abort", finish);
            resolve();
          };
          const timer = setTimeout(finish, backoff);
          controller.signal.addEventListener("abort", finish, { once: true });
          if (controller.signal.aborted) finish();
        });
        backoff = Math.min(backoff * 2, 5000);
      }
    })();
    return () => controller.abort();
  };

  const runStream: Host["runStream"] = (runId) => ({
    [Symbol.asyncIterator]() {
      const queue: TimelineEvent[] = [];
      const controller = new AbortController();
      let ended = false;
      let failure: Error | null = null;
      let wake: (() => void) | null = null;
      void consume(
        `/stream?runId=${encodeURIComponent(runId)}`,
        controller.signal,
        (event, data) => {
          if (controller.signal.aborted) return false;
          if (event === "event") {
            queue.push(data as TimelineEvent);
            wake?.();
          }
          if (event === "end") {
            if (data !== null) throw new Error(String(data));
            return false;
          }
          return true;
        },
      )
        .catch((error: unknown) => {
          if (!controller.signal.aborted)
            failure = error instanceof Error ? error : new Error(String(error));
        })
        .finally(() => {
          ended = true;
          wake?.();
        });
      return {
        async next(): Promise<IteratorResult<TimelineEvent>> {
          while (!queue.length && !ended) await new Promise<void>((resolve) => (wake = resolve));
          wake = null;
          if (queue.length) return { value: queue.shift()!, done: false };
          if (failure) throw failure;
          return { value: undefined, done: true };
        },
        async return(): Promise<IteratorResult<TimelineEvent>> {
          controller.abort();
          ended = true;
          failure = null;
          queue.length = 0;
          wake?.();
          return { value: undefined, done: true };
        },
      };
    },
  });

  return new Proxy({} as Host, {
    get(_target, key) {
      if (key === "subscribe") return subscribe;
      if (key === "runStream") return runStream;
      if (typeof key !== "string" || ABSENT.has(key) || !HOST_METHOD_SET.has(key)) return undefined;
      return (...args: unknown[]) => call(key, args);
    },
    has(_target, key) {
      return (
        key === "subscribe" ||
        key === "runStream" ||
        (typeof key === "string" && !ABSENT.has(key) && HOST_METHOD_SET.has(key))
      );
    },
  });
}
