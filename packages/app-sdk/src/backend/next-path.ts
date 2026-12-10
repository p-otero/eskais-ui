import { isString } from "../core/guards.ts"

const probeOrigin = "https://app.invalid"

export const nextParam = "next"

const hasControlCharacter = (text: string) =>
  Array.from(text).some((character) => {
    const code = character.charCodeAt(0)
    return code < 0x20 || code === 0x7f
  })

/**
 * The path, query and hash of `raw` when it stays on this origin, `fallback` otherwise. Takes a search param's value
 * as it comes, a list included.
 */
export function safeNextPath(raw: unknown, fallback = "/"): string {
  const given: unknown = Array.isArray(raw) ? raw[0] : raw
  if (!isString(given) || !given.startsWith("/")) return fallback
  // Security: `//evil.example`, `/\evil.example` and control characters would leave the origin; parsing against a
  // probe origin catches every form a browser would follow elsewhere.
  if (hasControlCharacter(given)) return fallback
  let url: URL
  try {
    url = new URL(given, probeOrigin)
  } catch {
    return fallback
  }
  if (url.origin !== probeOrigin) return fallback
  // Security: the parser resolves dot segments (`/.//evil.example`, `/%2e//evil.example`) into a path that starts with
  // `//`, which a browser follows as a protocol-relative URL to another host.
  if (/^\/[/\\]/u.test(url.pathname)) return fallback
  return `${url.pathname}${url.search}${url.hash}`
}

/** `signIn` with `?next=<path>`, or `signIn` alone for the home page. */
export function signInHref(signIn: string, next?: string): string {
  const path = next === undefined ? undefined : safeNextPath(next, "")
  if (path === undefined || path === "" || path === "/") return signIn
  const joiner = signIn.includes("?") ? "&" : "?"
  return `${signIn}${joiner}${nextParam}=${encodeURIComponent(path)}`
}

export type BackendRewrite = { source: string; destination: string }

/**
 * For `next.config`'s `rewrites()`: each path prefix (`/api` by default) of the app's origin goes to the same path on
 * `baseUrl`, so the browser calls its own origin and the backend's cookie stays first-party.
 */
export function backendRewrites(baseUrl: string, prefixes: readonly string[] = ["/api"]): BackendRewrite[] {
  const base = baseUrl.replace(/\/+$/u, "")
  return prefixes.map((prefix) => {
    const path = `/${prefix.replace(/^\/+|\/+$/gu, "")}`
    return { source: `${path}/:path*`, destination: `${base}${path}/:path*` }
  })
}
