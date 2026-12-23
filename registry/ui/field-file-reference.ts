function fileOf(value: unknown): { url: string | undefined; name: string } | undefined {
  if (typeof value === "string")
    return {
      url: value,
      name: decodeURIComponent(value.split(/[/?#]/u).findLast(Boolean) ?? value),
    }
  if (typeof File !== "undefined" && value instanceof File) return { url: undefined, name: value.name }
  if (typeof value === "object" && value !== null) {
    const url =
      "url" in value && typeof value.url === "string"
        ? value.url
        : "src" in value && typeof value.src === "string"
          ? value.src
          : undefined
    const name = "name" in value && typeof value.name === "string" ? value.name : undefined
    if (url !== undefined || name !== undefined) return { url, name: name ?? fileOf(url)?.name ?? "" }
  }
  return undefined
}

export { fileOf }
