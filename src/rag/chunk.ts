import type { ParsedPage } from './parse';

export interface TextChunk {
  index: number;
  page: number;
  text: string;
}

const TARGET_CHARS = 3200; // ~800 tokens
const OVERLAP_CHARS = 400; // ~100 tokens

/**
 * Splits parsed pages into overlapping ~800-token chunks while preserving
 * page numbers for accurate PDF citations.
 */
export function chunkDocumentPages(pages: ParsedPage[]): TextChunk[] {
  const chunks: TextChunk[] = [];
  let index = 0;

  for (const { page, text } of pages) {
    if (!text.trim()) continue;

    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + TARGET_CHARS, text.length);

      // Prefer breaking on a paragraph or sentence boundary near the target window
      if (end < text.length) {
        const windowStart = Math.max(start + Math.floor(TARGET_CHARS * 0.65), start);
        const slice = text.slice(windowStart, end);
        const paraBreak = slice.lastIndexOf('\n\n');
        const sentenceBreak = Math.max(
          slice.lastIndexOf('. '),
          slice.lastIndexOf('? '),
          slice.lastIndexOf('! '),
          slice.lastIndexOf('\n')
        );

        if (paraBreak > 0) {
          end = windowStart + paraBreak;
        } else if (sentenceBreak > 0) {
          end = windowStart + sentenceBreak + 1;
        }
      }

      const segment = text.slice(start, end).trim();
      if (segment.length > 0) {
        chunks.push({
          index: index++,
          page,
          text: segment,
        });
      }

      if (end >= text.length) break;
      const nextStart = Math.max(end - OVERLAP_CHARS, start + 1);
      start = nextStart;
    }
  }

  return chunks;
}
