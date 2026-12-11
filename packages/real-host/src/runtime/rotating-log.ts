import { appendFileSync, statSync, writeFileSync } from "node:fs";

/** `stdout.log` is truncated once it passes this, with a line saying so. */
export const LOG_LIMIT_BYTES = 50 * 1024 * 1024;

export class RotatingLog {
  #size: number;

  constructor(
    private readonly file: string,
    private readonly limit = LOG_LIMIT_BYTES,
  ) {
    this.#size = sizeOf(file);
  }

  write(chunk: string | Buffer): void {
    const bytes = typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length;
    try {
      if (this.#size + bytes > this.limit) {
        const note = `[align] 日志超过 ${Math.round(this.limit / 1024 / 1024)} MB，已从此处截断 / log truncated here\n`;
        writeFileSync(this.file, note);
        this.#size = Buffer.byteLength(note);
      }
      appendFileSync(this.file, chunk);
      this.#size += bytes;
    } catch {
      // Losing a log line must never take a Run down with it.
    }
  }
}

function sizeOf(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}
