/** Vite alias：@/infrastructure/identity/worker-api-access-token */
import { getEvalRuntime } from './eval-runtime'

export async function getWorkerApiAccessToken(): Promise<string | null> {
  try {
    return getEvalRuntime().accessToken
  } catch {
    return null
  }
}
