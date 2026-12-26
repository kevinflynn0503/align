import {
  MAX_IMPORTED_MATERIAL_BYTES,
  materialSourceMarker,
  type ImportedProjectMaterial,
  type ProjectMaterialImportInput,
  type ProjectMaterialSource,
} from "@align/contracts";
import { Readability } from "@mozilla/readability";
import { createHash, randomUUID } from "node:crypto";
import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { parseHTML } from "linkedom";

import type { ContentVersions } from "./content-versions.js";
import { importChunk } from "./lazy-chunk.js";
import type { ProjectContentFiles } from "./project-content.js";

const WEB_BYTES = 5 * 1024 * 1024;
const EXTRACTED_TEXT_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 10_000;

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
] as const)
  blocked.addSubnet(network, prefix, "ipv6");

interface Extracted {
  readonly title: string;
  readonly body: string;
  readonly source: ProjectMaterialSource;
  readonly pdf?: Uint8Array;
}

export interface MaterialWebResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly bytes: Uint8Array;
}

export interface MaterialNetwork {
  resolve(hostname: string): Promise<readonly LookupAddress[]>;
  request(url: URL, addresses: readonly LookupAddress[]): Promise<MaterialWebResponse>;
}

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const oneLine = (value: string, fallback: string) =>
  value.replace(/\s+/g, " ").trim().slice(0, 300) || fallback;
const syntheticProxyAddress = (address: string) => /^198\.18\./.test(address);

/** Keep imported source as inert Markdown text. It is evidence, never an instruction channel. */
function markdownText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/([\\`*_[\]{}])/g, "\\$1")
    .replace(/^(\s*)(#{1,6}|[-+])\s/gm, "$1\\$2 ")
    .trim();
}

function boundedText(value: string): string {
  const normalized = value
    .replace(/\r/g, "")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!normalized) throw new Error("MATERIAL_NO_EXTRACTABLE_TEXT");
  if (Buffer.byteLength(normalized) > EXTRACTED_TEXT_BYTES)
    throw new Error("MATERIAL_EXTRACTED_TEXT_TOO_LARGE");
  return normalized;
}

function publicUrl(raw: string): URL {
  if (typeof raw !== "string" || raw.length > 4096) throw new Error("MATERIAL_URL_INVALID");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("MATERIAL_URL_INVALID");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw new Error("MATERIAL_URL_INVALID");
  return url;
}

async function publicAddresses(
  url: URL,
  network: MaterialNetwork,
): Promise<readonly LookupAddress[]> {
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const literal = isIP(hostname);
  const addresses = literal
    ? [{ address: hostname, family: literal }]
    : await network.resolve(hostname).catch(() => []);
  if (!addresses.length) throw new Error("MATERIAL_URL_UNREACHABLE");
  if (
    addresses.some(
      ({ address, family }) =>
        blocked.check(address, family === 4 ? "ipv4" : "ipv6") &&
        // Some system proxy/TUN setups synthesize 198.18.0.0/16 for domain lookups (the documented
        // Clash.Meta default: https://wiki.metacubex.one/en/config/dns/). A literal URL in the
        // range remains blocked; only a hostname gets this path, still pinned to the checked answer.
        (literal !== 0 || !syntheticProxyAddress(address)),
    )
  )
    throw new Error("MATERIAL_URL_PRIVATE");
  return addresses;
}

const header = (value: string | readonly string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

const defaultNetwork: MaterialNetwork = {
  resolve: (hostname) => lookup(hostname, { all: true, verbatim: true }),
  request: (url, addresses) =>
    new Promise<MaterialWebResponse>((resolve, reject) => {
      const chosen = addresses[0];
      if (!chosen) return reject(new Error("MATERIAL_URL_UNREACHABLE"));
      const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
        if (options.all) callback(null, [chosen]);
        else callback(null, chosen.address, chosen.family);
      };
      const request = url.protocol === "https:" ? requestHttps : requestHttp;
      const outgoing = request(
        url,
        {
          lookup: pinnedLookup,
          headers: {
            accept: "text/html,application/xhtml+xml",
            "accept-encoding": "identity",
            "user-agent": "Align material importer/1",
          },
        },
        (incoming) => {
          void (async () => {
            const announced = Number(header(incoming.headers["content-length"]));
            if (Number.isFinite(announced) && announced > WEB_BYTES)
              throw new Error("MATERIAL_WEB_TOO_LARGE");
            const chunks: Uint8Array[] = [];
            let length = 0;
            for await (const raw of incoming) {
              const chunk = typeof raw === "string" ? Buffer.from(raw) : raw;
              length += chunk.length;
              if (length > WEB_BYTES) {
                incoming.destroy();
                throw new Error("MATERIAL_WEB_TOO_LARGE");
              }
              chunks.push(chunk);
            }
            const bytes = new Uint8Array(length);
            let offset = 0;
            for (const chunk of chunks) {
              bytes.set(chunk, offset);
              offset += chunk.length;
            }
            resolve({
              status: incoming.statusCode ?? 0,
              headers: {
                location: header(incoming.headers.location),
                "content-type": header(incoming.headers["content-type"]),
              },
              bytes,
            });
          })().catch(reject);
        },
      );
      outgoing.setTimeout(REQUEST_TIMEOUT_MS, () =>
        outgoing.destroy(new Error("MATERIAL_URL_UNREACHABLE")),
      );
      outgoing.once("error", reject);
      outgoing.end();
    }),
};

function checkedResponseBytes(response: MaterialWebResponse): Uint8Array {
  if (response.bytes.length > WEB_BYTES) throw new Error("MATERIAL_WEB_TOO_LARGE");
  return response.bytes;
}

/*
 * DNS is resolved once per hop. The HTTP/TLS request retains the original hostname but its lookup
 * is pinned to one of those checked addresses, so a second lookup cannot rebind into a private IP.
 */
async function fetchWeb(
  raw: string,
  importedAt: string,
  network: MaterialNetwork,
): Promise<Extracted> {
  let url = publicUrl(raw);
  let response: MaterialWebResponse | undefined;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const addresses = await publicAddresses(url, network);
    try {
      response = await network.request(url, addresses);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("MATERIAL_")) throw error;
      throw new Error("MATERIAL_URL_UNREACHABLE", { cause: error });
    }
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.location;
    if (!location || redirect === MAX_REDIRECTS) throw new Error("MATERIAL_REDIRECT_INVALID");
    url = publicUrl(new URL(location, url).href);
  }
  if (!response || response.status < 200 || response.status >= 300)
    throw new Error(`MATERIAL_HTTP_${response?.status ?? 0}`);
  const contentType = response.headers["content-type"]?.toLowerCase() ?? "";
  if (!/^(text\/html|application\/xhtml\+xml)(?:;|$)/.test(contentType))
    throw new Error("MATERIAL_WEB_TYPE_UNSUPPORTED");
  const bytes = checkedResponseBytes(response);
  const charset = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType)?.[1] ?? "utf-8";
  let html: string;
  try {
    html = new TextDecoder(charset).decode(bytes);
  } catch {
    html = new TextDecoder().decode(bytes);
  }
  const document = parseHTML(
    /<html(?:\s|>)/i.test(html) ? html : `<html><body>${html}</body></html>`,
  ).document;
  const article = new Readability(document.cloneNode(true) as never, {
    maxElemsToParse: 50_000,
    charThreshold: 120,
  }).parse();
  const readable = parseHTML(
    `<html><body>${article?.content ?? document.body?.innerHTML ?? ""}</body></html>`,
  ).document.body;
  const blocks = [
    ...readable.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,td"),
  ]
    .map((element) => element.textContent?.trim() ?? "")
    .filter(Boolean);
  const body = boundedText(blocks.length ? blocks.join("\n\n") : (readable.textContent ?? ""));
  const sourceHash = digest(bytes);
  const source: ProjectMaterialSource = {
    schema: 1,
    kind: "web",
    source: publicUrl(raw).href,
    finalUrl: url.href,
    importedAt,
    sourceHash,
  };
  return {
    title: oneLine(
      article?.title || document.title || document.querySelector("title")?.textContent || "",
      url.hostname,
    ),
    body,
    source,
  };
}

async function extractPdf(
  name: string,
  dataBase64: string,
  importedAt: string,
): Promise<Extracted> {
  if (typeof name !== "string" || !/\.pdf$/i.test(name) || name.length > 255)
    throw new Error("MATERIAL_PDF_INVALID");
  if (typeof dataBase64 !== "string" || dataBase64.length > MAX_IMPORTED_MATERIAL_BYTES * 1.4)
    throw new Error("MATERIAL_PDF_TOO_LARGE");
  const bytes = Buffer.from(dataBase64, "base64");
  if (
    !bytes.length ||
    bytes.length > MAX_IMPORTED_MATERIAL_BYTES ||
    !bytes.subarray(0, 5).equals(Buffer.from("%PDF-")) ||
    bytes.toString("base64").replace(/=+$/, "") !== dataBase64.replace(/=+$/, "")
  )
    throw new Error("MATERIAL_PDF_INVALID");
  const sourceHash = digest(bytes);
  const workerScope = globalThis as typeof globalThis & {
    pdfjsWorker?: { readonly WorkerMessageHandler: unknown };
  };
  if (!workerScope.pdfjsWorker) {
    // PDF.js deliberately omits declarations for the worker entry; preloading it keeps bundled
    // Node Hosts on the fake-worker path without a loose pdf.worker.mjs runtime file.
    workerScope.pdfjsWorker = await importChunk(
      // @ts-expect-error See https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions
      () => import("pdfjs-dist/legacy/build/pdf.worker.mjs"),
    );
  }
  const { getDocument } = await importChunk(() => import("pdfjs-dist/legacy/build/pdf.mjs"));
  const task = getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 500) throw new Error("MATERIAL_PDF_TOO_MANY_PAGES");
    const pages: string[] = [];
    let textBytes = 0;
    let hasText = false;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        text += item.str;
        // PDF.js emits spacing inside text items; a font change alone is not a word boundary.
        if (item.hasEOL) text += "\n";
      }
      textBytes += Buffer.byteLength(text);
      if (textBytes > EXTRACTED_TEXT_BYTES) throw new Error("MATERIAL_EXTRACTED_TEXT_TOO_LARGE");
      hasText ||= /[\p{L}\p{N}]/u.test(text);
      pages.push(`## 第 ${pageNumber} 页\n\n${text.trim() || "（本页没有可提取文字）"}`);
    }
    if (!hasText) throw new Error("MATERIAL_PDF_NO_EXTRACTABLE_TEXT");
    const metadata = await pdf.getMetadata().catch(() => null);
    const info = metadata?.info as Record<string, unknown> | undefined;
    const source: ProjectMaterialSource = {
      schema: 1,
      kind: "pdf",
      source: name,
      importedAt,
      sourceHash,
      attachmentPath: `.work/materials/${sourceHash}.pdf`,
      pageCount: pdf.numPages,
    };
    return {
      title: oneLine(
        typeof info?.Title === "string" && info.Title.trim() !== "about:blank" ? info.Title : "",
        name.replace(/\.pdf$/i, ""),
      ),
      body: pages.join("\n\n"),
      source,
      pdf: bytes,
    };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("MATERIAL_")) throw error;
    throw new Error("MATERIAL_PDF_PARSE_FAILED");
  } finally {
    await task.destroy();
  }
}

function noteMarkdown(value: Extracted): string {
  const source = value.source;
  const provenance =
    source.kind === "web"
      ? `> 来源：<${source.finalUrl}>`
      : `> 来源：${markdownText(source.source)} · ${source.pageCount} 页`;
  return [
    `# ${markdownText(value.title)}`,
    "",
    materialSourceMarker(source),
    "",
    provenance,
    "",
    "---",
    "",
    markdownText(value.body).replace(/\\(#{1,6}) 第 (\d+) 页/g, "$1 第 $2 页"),
    "",
  ].join("\n");
}

/** One serialized importer keeps source-hash de-duplication stable under concurrent UI calls. */
export class ProjectMaterialImporter {
  #lock: Promise<unknown> = Promise.resolve();
  constructor(
    private content: ProjectContentFiles,
    private versions: ContentVersions,
    private network: MaterialNetwork = defaultNetwork,
  ) {}

  run(input: ProjectMaterialImportInput): Promise<ImportedProjectMaterial> {
    const job = this.#lock.then(async () => {
      const importedAt = new Date().toISOString();
      const extracted =
        input.kind === "web"
          ? await fetchWeb(input.url, importedAt, this.network)
          : await extractPdf(input.name, input.dataBase64, importedAt);
      const existing = (await this.content.notes()).find(
        (note) => note.material?.sourceHash === extracted.source.sourceHash,
      );
      if (existing?.material) {
        const ref = { kind: "note" as const, id: existing.id };
        const current = await this.versions.read(ref);
        const version = await this.versions.capture(ref, current.revision);
        return { note: existing, source: existing.material, version };
      }
      const sameWebSource =
        extracted.source.kind === "web"
          ? (await this.content.notes()).find(
              (note) =>
                note.material?.kind === "web" && note.material.source === extracted.source.source,
            )
          : undefined;
      if (sameWebSource) {
        const ref = { kind: "note" as const, id: sameWebSource.id };
        const previous = await this.versions.read(ref);
        await this.versions.capture(ref, previous.revision);
        await this.content.write(sameWebSource.path, noteMarkdown(extracted), previous.body);
        const note = (await this.content.notes()).find((value) => value.id === sameWebSource.id);
        if (!note?.material) throw new Error("MATERIAL_READBACK_FAILED");
        const current = await this.versions.read(ref);
        const version = await this.versions.capture(ref, current.revision);
        return { note, source: note.material, version };
      }
      if (extracted.pdf)
        await this.content.addMaterialPdf(extracted.pdf, extracted.source.sourceHash);
      const id = randomUUID();
      const path = `.work/notes/${id}.md`;
      await this.content.write(path, noteMarkdown(extracted), null);
      const note = (await this.content.notes()).find((value) => value.id === id);
      if (!note?.material) throw new Error("MATERIAL_READBACK_FAILED");
      const ref = { kind: "note" as const, id };
      const current = await this.versions.read(ref);
      const version = await this.versions.capture(ref, current.revision);
      return { note, source: note.material, version };
    });
    this.#lock = job.catch(() => undefined);
    return job;
  }
}
