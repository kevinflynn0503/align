#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const sourcePath = join(root, "resources/brand/selected/align-mark.png");
const originPath = join(root, "resources/brand/selected/ORIGIN.json");
const manifestPath = join(root, "apps/desktop/build/icon-manifest.json");
const appSizes = [16, 32, 48, 64, 128, 256, 512, 1024];
const appIcoSizes = [16, 32, 48, 64, 128, 256];
const faviconSizes = [16, 32, 48];
const rel = (path) => relative(root, path).split("\\").join("/");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

function pngInfo(bytes) {
  if (!bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    throw new Error("not a PNG");
  const info = {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    bitDepth: bytes[24],
    colorType: bytes[25],
  };
  if (info.bitDepth !== 8 || info.colorType !== 6)
    throw new Error("generated image must be 8-bit RGBA PNG");
  return info;
}

function assertPng(bytes, size, name) {
  const info = pngInfo(bytes);
  if (info.width !== size || info.height !== size)
    throw new Error(`${name} is not ${size}×${size}`);
}

/*
 * Three framings of one mark, all on a 1024 canvas.
 *
 * `mark` is the transparent glyph the website and the in-app brand use.
 *
 * `tile` is the rounded square Windows and Linux carry. Neither platform masks
 * an application icon, so the body may fill most of the canvas.
 *
 * `mac` is the same square on Apple's macOS application-icon grid: an 824×824
 * body centred in 1024 — a 100 inset — with a 185.4 corner radius. The Dock
 * draws an app icon at the tile size without insetting it further, so a body
 * larger than the grid renders a visible step bigger than every neighbouring
 * app. The 928 body `tile` uses is 12.6% wider than the grid allows, which is
 * why Align used to stand out in the Dock.
 */
const FRAMINGS = {
  mark: { mark: 1024, at: 0 },
  tile: { body: 928, inset: 48, radius: 216, mark: 636, at: 194 },
  mac: { body: 824, inset: 100, radius: 185.4, mark: 565, at: 229.5 },
};

function wrapperSvg(source, origin, kind) {
  const framings = FRAMINGS[kind];
  if (!framings) throw new Error(`unknown icon framing: ${kind}`);
  const [left, top, right, bottom] = origin.source.inspection.alphaBbox;
  const content = Math.max(right - left, bottom - top);
  const framing = content / 0.84;
  const x = (left + right - framing) / 2;
  const y = (top + bottom - framing) / 2;
  const image = `<image href="data:image/png;base64,${source.toString("base64")}" x="0" y="0" width="1254" height="1254"/>`;
  const mark = `<svg x="${framings.at}" y="${framings.at}" width="${framings.mark}" height="${framings.mark}" viewBox="${x} ${y} ${framing} ${framing}">${image}</svg>`;
  const background = framings.body
    ? `<rect x="${framings.inset}" y="${framings.inset}" width="${framings.body}" height="${framings.body}" rx="${framings.radius}" fill="#faf9f6"/>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><title>Align</title>${background}${mark}</svg>`;
}

function render(source, output) {
  execFileSync("sips", ["-s", "format", "png", source, "--out", output], { stdio: "ignore" });
  assertPng(readFileSync(output), 1024, output);
}

function resize(source, output, size) {
  execFileSync("sips", ["-z", String(size), String(size), source, "--out", output], {
    stdio: "ignore",
  });
  assertPng(readFileSync(output), size, output);
}

function packIco(entries) {
  const header = Buffer.alloc(6 + entries.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, bytes }, index) => {
    const at = 6 + index * 16;
    header[at] = size === 256 ? 0 : size;
    header[at + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(bytes.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += bytes.length;
  });
  return Buffer.concat([header, ...entries.map(({ bytes }) => bytes)]);
}

function readIcoSizes(bytes) {
  if (bytes.readUInt16LE(0) || bytes.readUInt16LE(2) !== 1) throw new Error("not an ICO");
  return Array.from({ length: bytes.readUInt16LE(4) }, (_, index) => {
    const at = 6 + index * 16;
    const size = bytes[at] || 256;
    const length = bytes.readUInt32LE(at + 8);
    const offset = bytes.readUInt32LE(at + 12);
    assertPng(bytes.subarray(offset, offset + length), size, `ICO frame ${index}`);
    return size;
  });
}

function icnsPngSizes(bytes) {
  if (bytes.subarray(0, 4).toString("ascii") !== "icns") throw new Error("not an ICNS");
  const signature = Buffer.from("89504e470d0a1a0a", "hex");
  const sizes = new Set();
  for (let at = bytes.indexOf(signature); at >= 0; at = bytes.indexOf(signature, at + 8)) {
    const info = pngInfo(bytes.subarray(at));
    if (info.width === info.height) sizes.add(info.width);
  }
  return [...sizes].sort((a, b) => a - b);
}

function atomicWrite(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.generated-${process.pid}`;
  writeFileSync(temporary, bytes);
  renameSync(temporary, path);
}

function generate() {
  if (process.platform !== "darwin")
    throw new Error("generation requires macOS sips and iconutil; use --check elsewhere");
  const source = readFileSync(sourcePath);
  const origin = JSON.parse(readFileSync(originPath, "utf8"));
  if (hash(source) !== origin.source.sha256)
    throw new Error("selected source differs from ORIGIN.json");
  const temporary = mkdtempSync(join(tmpdir(), "align-icons-"));
  const outputs = new Map();
  try {
    const transparentSvg = join(temporary, "mark.svg");
    const tileSvg = join(temporary, "tile.svg");
    const macSvg = join(temporary, "mac.svg");
    const transparentMaster = join(temporary, "mark.png");
    const tileMaster = join(temporary, "tile.png");
    const macMaster = join(temporary, "mac.png");
    writeFileSync(transparentSvg, wrapperSvg(source, origin, "mark"));
    writeFileSync(tileSvg, wrapperSvg(source, origin, "tile"));
    writeFileSync(macSvg, wrapperSvg(source, origin, "mac"));
    render(transparentSvg, transparentMaster);
    render(tileSvg, tileMaster);
    render(macSvg, macMaster);

    const appPngs = new Map();
    for (const size of appSizes) {
      const output = join(temporary, `icon-${size}.png`);
      if (size === 1024) cpSync(tileMaster, output);
      else resize(tileMaster, output, size);
      const bytes = readFileSync(output);
      appPngs.set(size, bytes);
      outputs.set(
        size === 1024 ? "apps/desktop/build/icon.png" : `apps/desktop/build/icon-${size}.png`,
        bytes,
      );
    }
    outputs.set(
      "apps/desktop/build/icon.ico",
      packIco(appIcoSizes.map((size) => ({ size, bytes: appPngs.get(size) }))),
    );

    /*
     * The ICNS is the only output on Apple's grid, and it is the only icon the
     * Dock reads for a packaged app. The committed PNGs and the ICO keep the
     * fuller `tile` body that Windows and Linux want.
     */
    const macPngs = new Map();
    for (const size of appSizes) {
      const output = join(temporary, `mac-${size}.png`);
      if (size === 1024) cpSync(macMaster, output);
      else resize(macMaster, output, size);
      macPngs.set(size, readFileSync(output));
    }

    const iconset = join(temporary, "icon.iconset");
    mkdirSync(iconset);
    for (const [name, size] of [
      ["icon_16x16.png", 16],
      ["icon_16x16@2x.png", 32],
      ["icon_32x32.png", 32],
      ["icon_32x32@2x.png", 64],
      ["icon_128x128.png", 128],
      ["icon_128x128@2x.png", 256],
      ["icon_256x256.png", 256],
      ["icon_256x256@2x.png", 512],
      ["icon_512x512.png", 512],
      ["icon_512x512@2x.png", 1024],
    ])
      writeFileSync(join(iconset, name), macPngs.get(size));
    const icns = join(temporary, "icon.icns");
    execFileSync("iconutil", ["-c", "icns", iconset, "-o", icns], { stdio: "ignore" });
    outputs.set("apps/desktop/build/icon.icns", readFileSync(icns));

    for (const [path, size] of [
      ["apps/site/public/brand/align-mark.png", 512],
      ["packages/ui/src/components/align-mark.png", 256],
    ]) {
      const output = join(temporary, `mark-${size}.png`);
      resize(transparentMaster, output, size);
      outputs.set(path, readFileSync(output));
    }

    const favicons = new Map();
    for (const size of [...faviconSizes, 128, 180]) {
      const output = join(temporary, `favicon-${size}.png`);
      resize(tileMaster, output, size);
      favicons.set(size, readFileSync(output));
    }
    const faviconIco = packIco(faviconSizes.map((size) => ({ size, bytes: favicons.get(size) })));
    for (const publicRoot of ["apps/site/public", "packages/ui/public"]) {
      outputs.set(`${publicRoot}/favicon.png`, favicons.get(128));
      outputs.set(`${publicRoot}/favicon.ico`, faviconIco);
      outputs.set(`${publicRoot}/apple-touch-icon.png`, favicons.get(180));
    }

    const manifest = {
      version: 1,
      generator: "apps/desktop/scripts/generate-icons.mjs",
      source: { path: rel(sourcePath), sha256: hash(source) },
      outputs: Object.fromEntries(
        [...outputs]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([path, bytes]) => [path, { bytes: bytes.length, sha256: hash(bytes) }]),
      ),
    };
    outputs.set(rel(manifestPath), Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
    for (const [path, bytes] of outputs) atomicWrite(join(root, path), bytes);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function check() {
  const source = readFileSync(sourcePath);
  const origin = JSON.parse(readFileSync(originPath, "utf8"));
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (hash(source) !== origin.source.sha256 || hash(source) !== manifest.source.sha256)
    throw new Error("selected source provenance mismatch");
  for (const [path, expected] of Object.entries(manifest.outputs)) {
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== expected.bytes || hash(bytes) !== expected.sha256)
      throw new Error(`${path} differs from icon-manifest.json`);
  }
  appSizes.forEach((size) =>
    assertPng(
      readFileSync(
        join(
          root,
          size === 1024 ? "apps/desktop/build/icon.png" : `apps/desktop/build/icon-${size}.png`,
        ),
      ),
      size,
      `desktop icon ${size}`,
    ),
  );
  for (const [path, size] of [
    ["apps/site/public/brand/align-mark.png", 512],
    ["packages/ui/src/components/align-mark.png", 256],
    ["apps/site/public/favicon.png", 128],
    ["packages/ui/public/favicon.png", 128],
    ["apps/site/public/apple-touch-icon.png", 180],
    ["packages/ui/public/apple-touch-icon.png", 180],
  ])
    assertPng(readFileSync(join(root, path)), size, path);
  if (
    JSON.stringify(readIcoSizes(readFileSync(join(root, "apps/desktop/build/icon.ico")))) !==
    JSON.stringify(appIcoSizes)
  )
    throw new Error("desktop ICO dimensions mismatch");
  for (const publicRoot of ["apps/site/public", "packages/ui/public"])
    if (
      JSON.stringify(readIcoSizes(readFileSync(join(root, publicRoot, "favicon.ico")))) !==
      JSON.stringify(faviconSizes)
    )
      throw new Error(`${publicRoot} favicon ICO dimensions mismatch`);
  const icns = icnsPngSizes(readFileSync(join(root, "apps/desktop/build/icon.icns")));
  if (JSON.stringify(icns) !== JSON.stringify([32, 64, 128, 256, 512, 1024]))
    throw new Error(`ICNS dimensions mismatch: ${icns.join(",")}`);
  console.log(
    `Verified ${Object.keys(manifest.outputs).length} assets from selected mark ${hash(source).slice(0, 12)}.`,
  );
}

if ((process.argv[2] ?? "--write") === "--write") {
  generate();
  check();
} else if (process.argv[2] === "--check") check();
else throw new Error("usage: generate-icons.mjs [--write|--check]");
