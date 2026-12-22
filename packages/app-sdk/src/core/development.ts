// Spec: bundlers replace the literal `process.env.NODE_ENV` (Vite, webpack, Next, esbuild), so it's written out here;
// where nothing replaced it and there's no `process`, reading it throws and the build counts as development.
declare const process: { readonly env: { readonly NODE_ENV?: string } }

export function inProduction() {
  try {
    return process.env.NODE_ENV === "production"
  } catch {
    return false
  }
}

/** Silent in production builds. */
export function warnInDevelopment(message: string) {
  if (inProduction()) return
  // oxlint-disable-next-line no-console -- Spec: conflicts and slow reads are reported to the developer in the console
  console.warn(message)
}

const warned = new Set<string>()

/** `warnInDevelopment` once per message. */
export function warnOnceInDevelopment(message: string) {
  if (warned.has(message)) return
  warned.add(message)
  warnInDevelopment(message)
}

/** A service's `headers` set `Authorization`, which never goes: the app's token is its one place. */
export function warnDroppedAuthorization(where: string) {
  warnOnceInDevelopment(
    `${where}: its own \`Authorization\` header isn't sent. The token has one place, \`defineApp({ token })\`, which sends it as \`Authorization: Bearer …\`.`,
  )
}
