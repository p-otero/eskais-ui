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
