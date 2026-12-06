import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export interface ParsedPage {
  page: number;
  text: string;
}

export interface ParsedDocument {
  type: 'pdf' | 'docx' | 'txt' | 'md';
  pageCount: number;
  pages: ParsedPage[];
}

export function detectFileType(file: File): 'pdf' | 'docx' | 'txt' | 'md' | null {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
  if (
    name.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (name.endsWith('.md') || name.endsWith('.markdown')) return 'md';
  if (name.endsWith('.txt') || file.type === 'text/plain') return 'txt';
  return null;
}

function cleanText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function parseDocumentFile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<ParsedDocument> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `"${file.name}" exceeds the 10 MB upload limit (${(file.size / (1024 * 1024)).toFixed(
        1
      )} MB).`
    );
  }

  const type = detectFileType(file);
  if (!type) {
    throw new Error(
      `Unsupported file format for "${file.name}". Upload PDF, DOCX, TXT, or MD files.`
    );
  }

  onProgress?.(5);

  if (type === 'txt' || type === 'md') {
    const raw = await file.text();
    const cleaned = cleanText(raw);
    onProgress?.(100);
    return {
      type,
      pageCount: 1,
      pages: cleaned ? [{ page: 1, text: cleaned }] : [],
    };
  }

  if (type === 'docx') {
    const arrayBuffer = await file.arrayBuffer();
    onProgress?.(35);
    const mammothModule = await import('mammoth');
    const mammoth = mammothModule.default ?? mammothModule;
    const result = await mammoth.extractRawText({ arrayBuffer });
    const cleaned = cleanText(result.value || '');
    onProgress?.(100);
    return {
      type: 'docx',
      pageCount: 1,
      pages: cleaned ? [{ page: 1, text: cleaned }] : [],
    };
  }

  // PDF via pdfjs-dist with Vite-bundled local worker URL and CSP-safe isEvalSupported: false
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    useSystemFonts: true,
  });

  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const pages: ParsedPage[] = [];

  for (let p = 1; p <= numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const strings: string[] = [];
    for (const item of content.items) {
      if ('str' in item && typeof item.str === 'string') {
        strings.push(item.str);
      }
    }
    const cleaned = cleanText(strings.join(' '));
    if (cleaned) {
      pages.push({ page: p, text: cleaned });
    }
    onProgress?.(Math.min(100, Math.round((p / numPages) * 100)));
    if (p % 3 === 0) {
      await yieldFrame();
    }
  }

  return {
    type: 'pdf',
    pageCount: numPages,
    pages,
  };
}
