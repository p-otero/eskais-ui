/**
 * Which words a key is looked up in: App SDK's (a language's own and the package's), the project's whole `catalog`, as
 * next-intl reads it with the namespace before the key, or `unseen`, a next-intl `t` whose namespace isn't in sight.
 */
export const KeyWords = { app: "app", catalog: "catalog", unseen: "unseen" } as const
export type KeyWords = (typeof KeyWords)[keyof typeof KeyWords]

export type KeyUse = { key: string; file: string; line: number; words: KeyWords }

/** A part of the catalogs given to a `defineLocale`: `path`, as `messages.en.eskais`, whose end is a section's name. */
export type CatalogPart = { at: string; path: readonly string[] }

export const joined = (...parts: readonly string[]) => parts.filter((part) => part !== "").join(".")

/** Whether a catalog has the word of each use: `messages` are the project's languages, `shipped` the package's. */
export function knownKeys(
  messages: readonly Readonly<Record<string, string>>[],
  shipped: readonly Readonly<Record<string, string>>[],
  parts: readonly CatalogPart[],
): (use: KeyUse) => boolean {
  const keys = new Set(messages.flatMap((locale) => Object.keys(locale)))
  const all = [...keys]
  const isSection = (path: string) => all.some((key) => key.startsWith(`${path}.`))
  const sections = new Map<string, { at: string; section: string }>()
  for (const { at, path } of parts) {
    const section = path.map((_part, from) => path.slice(from).join(".")).find(isSection)
    if (section !== undefined) sections.set(`${at} ${section}`, { at, section })
  }
  const inSection = (key: string) =>
    [...sections.values()].some(
      ({ at, section }) =>
        (at === "" || key.startsWith(`${at}.`)) &&
        keys.has(joined(section, at === "" ? key : key.slice(at.length + 1))),
    )
  const inPackage = (key: string) => shipped.some((words) => key in words)
  // Spec: an app merges the package's catalog into the section it gives App SDK, so next-intl reads its words there.
  const merged = (key: string) =>
    [...sections.values()].some(
      ({ at, section }) => at === "" && key.startsWith(`${section}.`) && inPackage(key.slice(section.length + 1)),
    )
  const inApp = (key: string) => keys.has(key) || inPackage(key) || inSection(key)
  return ({ key, words }) => {
    if (words === KeyWords.catalog) return keys.has(key) || merged(key)
    return inApp(key) || (words === KeyWords.unseen && all.some((each) => each.endsWith(`.${key}`)))
  }
}
