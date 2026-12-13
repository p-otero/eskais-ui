import { createBackend } from "@eskais/app-sdk/next/server"

export const backendUrl = process.env.BACKEND_URL ?? "http://localhost:4010"

export const serverBackend = createBackend({ baseUrl: backendUrl })
