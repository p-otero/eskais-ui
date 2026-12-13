import { createBackend } from "@eskais/app-sdk/next/server"

import { sessionBackend } from "./session-backend"

// Spec: the backend runs in this process (see `session-backend.ts`); a real app passes
// `baseUrl: process.env.BACKEND_URL` and leaves out `fetch`.
export const serverBackend = createBackend({
  baseUrl: "http://backend.internal",
  fetch: (input, init) => sessionBackend(new Request(input, init)),
})
