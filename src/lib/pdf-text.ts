/** A pdf.js text item (only the fields used here). */
export type PdfTextItem = { str: string; hasEOL?: boolean; transform?: number[]; width?: number };

/**
 * Joins pdf.js text items into lines. CV templates put dates, companies and
 * places in separate columns; a wide horizontal gap on the same line becomes
 * " | " so the parser can tell the fields apart instead of reading one run of words.
 */
export function pdfItemsToText(items: readonly PdfTextItem[]): string {
  let out = "", prev: PdfTextItem | null = null;
  for (const item of items) {
    if (prev) {
      const t = item.transform, p = prev.transform;
      if (prev.hasEOL) out += "\n";
      else if (t && p && item.str.trim() && prev.str.trim()) {
        const size = Math.max(Math.hypot(p[0], p[1]), 1);
        const sameLine = Math.abs(t[5] - p[5]) < size * 0.6;
        const gap = t[4] - (p[4] + (prev.width ?? 0));
        out += !sameLine ? "\n" : gap > size * 2.5 ? " | " : " ";
      } else out += " ";
    }
    out += item.str;
    prev = item;
  }
  return out + (prev?.hasEOL ? "\n" : " ");
}
