import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type NavLocaleHandle = {
  /** The app's languages: each code, named in its own language. */
  languages(): readonly { value: string; label: string }[]
  /** Why `language` (a code or a name) can't be chosen now, or nothing. */
  refuse(language: unknown): string | undefined
  set(language: unknown): void
}

const sentence = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

// Security: the agent bridge passes arguments unchecked; the handle only switches to a language the app ships.
const navLocale = definePrimitive({
  name: "nav-locale",
  options: { handle: "value" },
  state: (_options: { handle?: NavLocaleHandle }) => ({}),
  api: (context) => ({
    languages: () => context.options().handle?.languages() ?? [],
    set(language?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("set", "isn't available: the languages aren't ready")
      const why = handle.refuse(language)
      if (why !== undefined) return unavailable("set", `isn't available: ${sentence(why)}`)
      handle.set(language)
      return true
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["set"], items: (api) => api.languages() },
})

export { navLocale }
export type { NavLocaleHandle }
