import type { ChunkRecord, DocumentRecord, EmbeddingProviderId } from '../types';
import { EMBEDDING_MODELS } from '../providers/models.config';
import { deleteChunksForDoc, saveChunks, saveDocument } from '../storage/db';
import { generateId } from '../utils/tokens';
import { chunkDocumentPages } from './chunk';
import { embedTextsInBatches } from './embed';
import { detectFileType, MAX_UPLOAD_BYTES, parseDocumentFile } from './parse';

export async function indexUploadedDocument(params: {
  file: File;
  embeddingProvider: EmbeddingProviderId;
  apiKey: string;
  onUpdate: (doc: DocumentRecord) => void;
}): Promise<DocumentRecord> {
  const { file, embeddingProvider, apiKey, onUpdate } = params;

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(
        1
      )} MB, which exceeds the 10 MB limit.`
    );
  }

  const detected = detectFileType(file);
  if (!detected) {
    throw new Error(`Unsupported file type: "${file.name}". Use PDF, DOCX, TXT, or MD.`);
  }

  const docId = generateId();
  let doc: DocumentRecord = {
    id: docId,
    name: file.name,
    type: detected,
    size: file.size,
    status: 'parsing',
    progress: 5,
    pageCount: 0,
    chunkCount: 0,
    embeddingProvider,
    embeddingModel: EMBEDDING_MODELS[embeddingProvider],
    createdAt: Date.now(),
  };

  await saveDocument(doc);
  onUpdate(doc);

  try {
    const parsed = await parseDocumentFile(file, (parsePct) => {
      doc = { ...doc, progress: Math.max(5, Math.round(parsePct * 0.35)) };
      onUpdate(doc);
    });

    const textChunks = chunkDocumentPages(parsed.pages);
    if (textChunks.length === 0) {
      throw new Error('No readable text could be extracted from this file.');
    }

    doc = {
      ...doc,
      status: 'embedding',
      pageCount: parsed.pageCount,
      chunkCount: textChunks.length,
      progress: 40,
    };
    await saveDocument(doc);
    onUpdate(doc);

    const { vectors, model } = await embedTextsInBatches({
      provider: embeddingProvider,
      apiKey,
      texts: textChunks.map((c) => c.text),
      onProgress: (embPct) => {
        doc = { ...doc, progress: 40 + Math.round(embPct * 0.55) };
        onUpdate(doc);
      },
    });

    const chunkRecords: ChunkRecord[] = textChunks.map((c, idx) => ({
      id: `${docId}-${idx}`,
      docId,
      docName: file.name,
      text: c.text,
      page: c.page,
      vector: vectors[idx],
    }));

    await deleteChunksForDoc(docId);
    await saveChunks(chunkRecords);

    doc = {
      ...doc,
      status: 'ready',
      progress: 100,
      embeddingModel: model,
      errorMessage: undefined,
    };
    await saveDocument(doc);
    onUpdate(doc);
    return doc;
  } catch (err) {
    const msg =
      err && typeof err === 'object' && 'message' in err
        ? String((err as { message: unknown }).message)
        : 'Failed to index document.';
    doc = {
      ...doc,
      status: 'failed',
      progress: 0,
      errorMessage: msg,
    };
    await saveDocument(doc);
    onUpdate(doc);
    throw err;
  }
}
