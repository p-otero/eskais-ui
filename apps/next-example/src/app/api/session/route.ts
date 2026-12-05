import { sessionBackend } from "../../../admin/session-backend"

// Spec: in a real app `next.config`'s `rewrites: () => backendRewrites(process.env.BACKEND_URL)` sends `/api/*` to
// the backend, or `backendProxy` serves this path; here the backend runs in this process.
export const GET = sessionBackend
export const POST = sessionBackend
export const DELETE = sessionBackend
