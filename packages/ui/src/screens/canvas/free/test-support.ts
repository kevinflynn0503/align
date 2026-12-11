/**
 * happy-dom has no drawing surface; Excalidraw asks the 2D context for everything it paints and
 * measures, so it gets one that answers and forgets. Call once before a test renders a canvas.
 */
export function stubCanvasDrawing(): void {
  const context = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === "canvas"
          ? document.createElement("canvas")
          : key === "measureText"
            ? (text: string) => ({
                width: text.length * 8,
                actualBoundingBoxAscent: 12,
                actualBoundingBoxDescent: 4,
              })
            : key === "getImageData" || key === "createImageData"
              ? () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 })
              : key === "getTransform"
                ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
                : () => undefined,
      set: () => true,
    },
  );
  HTMLCanvasElement.prototype.getContext = (() =>
    context) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  if (!("Path2D" in globalThis)) Object.assign(globalThis, { Path2D: class {} });
  if (!("FontFace" in globalThis))
    Object.assign(globalThis, {
      FontFace: class {
        status = "unloaded";
        constructor(readonly family: string) {}
        load() {
          return Promise.resolve(this);
        }
      },
    });
  Object.assign(document.fonts, { has: () => false, add() {}, delete() {}, check: () => true });
}
