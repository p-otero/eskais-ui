export type AppearanceScriptProps = {
  /** A `defineAppearance(…)`. */
  appearance: { script(): string }
  /** The request's CSP nonce, for a `script-src` that allows inline scripts by nonce rather than by hash. */
  nonce?: string
}

/**
 * The look's inline script, for `<head>`: it puts the stored look on `<html>` before the first paint, on a page the
 * server doesn't render with `attributes()` (a static or client-only page). A server component as well as a client one.
 */
export function AppearanceScript({ appearance, nonce }: AppearanceScriptProps) {
  return (
    <script
      // Spec: browsers hide a script's nonce once it's parsed, so the hydrated attribute never matches the server's.
      suppressHydrationWarning
      {...(nonce === undefined ? {} : { nonce })}
      // Security: the script is the definition's own, with every value JSON-encoded and `<` escaped.
      dangerouslySetInnerHTML={{ __html: appearance.script() }}
    />
  )
}
