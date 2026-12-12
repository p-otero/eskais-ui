import { spawnSync } from "node:child_process"
import { basename } from "node:path"

/** What a provider is asked: to translate messages, or to review translations. */
export const ProviderTask = { translate: "translate-messages", audit: "review-translations" } as const
export type ProviderTask = (typeof ProviderTask)[keyof typeof ProviderTask]

export type TranslateRequest = {
  task: typeof ProviderTask.translate
  from: string
  to: string
  /** `placeholders` are the ICU arguments the translation must keep, sorted. */
  messages: { key: string; text: string; placeholders: readonly string[] }[]
}

export type AuditRequest = {
  task: typeof ProviderTask.audit
  from: string
  to: string
  messages: { key: string; text: string; translation: string }[]
}

export type ProviderRequest = TranslateRequest | AuditRequest

const endpoint = /^https?:\/\//u

/** How the sidecar names a provider: an endpoint's origin, a command's program, never its arguments or query. */
export function providerLabel(provider: string): string {
  if (endpoint.test(provider)) {
    try {
      return new URL(provider).origin
    } catch {
      return "endpoint"
    }
  }
  const program = /^\s*(?:"([^"]+)"|'([^']+)'|(\S+))/u.exec(provider)
  return basename(program?.[1] ?? program?.[2] ?? program?.[3] ?? "command")
}

export type ProviderAnswer = { ok: true; answer: unknown } | { ok: false; error: string }

function parseAnswer(text: string, from: string): ProviderAnswer {
  try {
    const answer: unknown = JSON.parse(text)
    return { ok: true, answer }
  } catch {
    return { ok: false, error: `${from} didn't answer with JSON: ${text.slice(0, 200)}` }
  }
}

async function post(provider: string, body: string, timeout: number): Promise<ProviderAnswer> {
  const from = providerLabel(provider)
  try {
    const response = await fetch(provider, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body,
      signal: AbortSignal.timeout(timeout),
    })
    const text = await response.text()
    if (!response.ok) return { ok: false, error: `${from} answered ${String(response.status)}: ${text.slice(0, 200)}` }
    return parseAnswer(text, from)
  } catch (error) {
    return { ok: false, error: `${from} can't be reached: ${error instanceof Error ? error.message : String(error)}` }
  }
}

function runCommand(provider: string, body: string, timeout: number): ProviderAnswer {
  const from = providerLabel(provider)
  const run = spawnSync(provider, { shell: true, input: body, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024 })
  if (run.error) return { ok: false, error: `${from} didn't run: ${run.error.message}` }
  if (run.status !== 0)
    return { ok: false, error: `${from} exited with ${String(run.status)}: ${run.stderr.trim().slice(0, 400)}` }
  return parseAnswer(run.stdout, from)
}

/**
 * Sends `request` as JSON to a command's standard input (run in a shell, with the environment it was given) or as the
 * body of a POST to an `http(s)://` endpoint, and reads its JSON answer. Nothing leaves without a provider.
 */
export function askProvider(provider: string, request: ProviderRequest, timeout: number): Promise<ProviderAnswer> {
  const body = JSON.stringify(request)
  if (endpoint.test(provider)) return post(provider, body, timeout)
  return Promise.resolve(runCommand(provider, body, timeout))
}
