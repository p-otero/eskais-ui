import { defineAction, ServiceErrorKind, ServiceFailure } from "@eskais/app-sdk"

type ProjectCall = { projectId: string; text?: string }

/** One of the server's procedures; it answers a refusal as `{ error }` with a 200. */
async function call(name: string, input: ProjectCall, signal: AbortSignal | undefined) {
  const response = await fetch(`/api/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  })
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  if (body.error !== undefined || !response.ok) {
    const message = body.error ?? `The server answered ${String(response.status)}.`
    throw new ServiceFailure({
      kind: ServiceErrorKind.validation,
      message,
      serverMessage: message,
      retryable: false,
      status: response.status,
    })
  }
  return body
}

export const archiveProject = defineAction<ProjectCall>({
  id: "projects.archive",
  run: (input, context) => call("archiveProject", input, context.signal),
})

export const postUpdate = defineAction<ProjectCall>({
  id: "projects.postUpdate",
  run: (input, context) => call("postUpdate", input, context.signal),
})
