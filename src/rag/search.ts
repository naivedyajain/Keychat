import type { ChunkRecord, EmbeddingProviderId } from '../types';
import { getAllChunks, listDocuments } from '../storage/db';
import { embedTextsInBatches } from './embed';

export interface DocumentSearchHit {
  docId: string;
  docName: string;
  page: number;
  text: string;
  score: number;
}

function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return -1;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function searchLocalDocuments(params: {
  query: string;
  topK?: number;
  embeddingProvider: EmbeddingProviderId;
  apiKey: string;
  docFilter?: string[];
}): Promise<{ hits: DocumentSearchHit[]; skippedMismatchCount: number }> {
  const topK = Math.max(1, Math.min(15, params.topK ?? 5));
  const [docs, allChunks] = await Promise.all([listDocuments(), getAllChunks()]);

  const readyDocs = docs.filter((d) => d.status === 'ready');
  if (readyDocs.length === 0) {
    return { hits: [], skippedMismatchCount: 0 };
  }

  const allowedDocIds = new Set(
    (params.docFilter && params.docFilter.length > 0
      ? readyDocs.filter((d) => params.docFilter!.includes(d.id))
      : readyDocs
    )
      .filter((d) => d.embeddingProvider === params.embeddingProvider)
      .map((d) => d.id)
  );

  const skippedMismatchCount = readyDocs.filter(
    (d) =>
      (!params.docFilter?.length || params.docFilter.includes(d.id)) &&
      d.embeddingProvider !== params.embeddingProvider
  ).length;

  const candidateChunks: ChunkRecord[] = allChunks.filter((c) => allowedDocIds.has(c.docId));
  if (candidateChunks.length === 0) {
    return { hits: [], skippedMismatchCount };
  }

  const { vectors } = await embedTextsInBatches({
    provider: params.embeddingProvider,
    apiKey: params.apiKey,
    texts: [params.query],
  });

  const queryVec = vectors[0];
  if (!queryVec) {
    return { hits: [], skippedMismatchCount };
  }

  const scored = candidateChunks
    .map((chunk) => ({
      docId: chunk.docId,
      docName: chunk.docName,
      page: chunk.page,
      text: chunk.text,
      score: cosineSimilarity(queryVec, chunk.vector),
    }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return { hits: scored, skippedMismatchCount };
}
