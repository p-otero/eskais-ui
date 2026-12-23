const codeWords = /^[a-z]+(?:[A-Z][a-z]+|[_-][a-z]+)*$/

/** A name from code as words, "inProgress" as "In progress". A short code ("kg", "en-US", "EUR") stays as it is. */
export function readable(name: string) {
  if (name.length < 3 || !codeWords.test(name)) return name
  const words = name
    .replaceAll(/([a-z])([A-Z])/gu, "$1 $2")
    .replaceAll(/[_-]/gu, " ")
    .toLowerCase()
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/**
 * English words in the singular by rule, "Countries" as "Country". A word that is the same in both ("Series") stays, and
 * an irregular one ("People") does too.
 */
export const singular = (words: string) =>
  /(?:series|species|news|ss|us|is)$/iu.test(words)
    ? words
    : words.replace(/ies$/iu, "y").replace(/(?<=ss|x|ch|sh)es$|s$/iu, "")
