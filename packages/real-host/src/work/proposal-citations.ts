/** Image observations are derived claims, never verbatim text from the source bytes. */
export function rejectImageQuote(image: boolean, quote: string | undefined, error: string): void {
  if (image && quote) throw new Error(error);
}
