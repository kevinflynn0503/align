const bridge = (channel: string) => `<script>
(() => {
  const channel = ${JSON.stringify(channel)};
  const send = (type, detail = {}) => parent.postMessage(
    { scope: "align-preview", channel, type, ...detail }, "*"
  );
  const locationPath = () => location.pathname + location.search + location.hash;
  window.open = (value) => {
    let target;
    try { target = new URL(String(value), location.href); }
    catch { send("error", { message: "invalid popup target" }); return null; }
    if (target.protocol === "http:" || target.protocol === "https:" || target.protocol === "mailto:")
      send("external", { url: target.href });
    else send("error", { message: "blocked popup: " + target.protocol });
    return null;
  };
  addEventListener("DOMContentLoaded", () => send("ready"), { once: true });
  addEventListener("pageshow", () => send("navigate", { path: locationPath() }));
  addEventListener("hashchange", () => send("navigate", { path: locationPath() }));
  addEventListener("error", (event) => {
    const target = event.target;
    if (target && target !== window) {
      const source = target.currentSrc || target.src || target.href || target.tagName;
      send("resource_error", { message: String(source || "resource unavailable") });
      return;
    }
    send("error", { message: String(event.message || "page error") });
  }, true);
  addEventListener("unhandledrejection", (event) => {
    send("error", { message: String(event.reason?.message || event.reason || "promise rejected") });
  });
  addEventListener("click", (event) => {
    const anchor = event.target?.closest?.("a[href]");
    if (!anchor) return;
    let target;
    try { target = new URL(anchor.href, location.href); }
    catch { event.preventDefault(); send("error", { message: "invalid link" }); return; }
    if (target.origin === location.origin && target.protocol === "http:") return;
    event.preventDefault();
    if (target.protocol === "http:" || target.protocol === "https:" || target.protocol === "mailto:")
      send("external", { url: target.href });
    else send("error", { message: "blocked link: " + target.protocol });
  }, true);
})();
</script>`;

/** Adds only the narrow navigation/error bridge; the project's own markup remains the page. */
export function instrumentHtml(html: string, channel: string): string {
  const script = bridge(channel);
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  if (head?.index !== undefined) {
    const insertion = head.index + head[0].length;
    return `${html.slice(0, insertion)}${script}${html.slice(insertion)}`;
  }
  return `${script}${html}`;
}

export function errorPage(message: string, channel: string): string {
  const safe = message.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return instrumentHtml(
    `<!doctype html><html><head><meta charset="utf-8"><title>Preview unavailable</title></head><body><main><h1>Preview unavailable</h1><p>${safe}</p></main></body></html>`,
    channel,
  );
}
