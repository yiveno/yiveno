/** Vite alias：@/infrastructure/ai/embed-api-client → 真实 bge-m3（经 runtime 缓存客户端）。 */
import { RAG_MS_EMBED_MODEL } from '../constants'
import { runtimeEmbedTexts } from './eval-runtime'

export const WORKER_EMBEDDING_MODEL = RAG_MS_EMBED_MODEL

export async function requestWorkerEmbeddings(
  _accessToken: string,
  texts: string[]
): Promise<{ model: string; dim: number; embeddings: number[][] }> {
  return runtimeEmbedTexts(texts)
}
