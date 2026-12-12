/** "1 error", "3 errors". */
export const counted = (value: number, one: string, other: string) => `${String(value)} ${value === 1 ? one : other}`

export const wordCount = (text: string) => text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length

/** A grammatical gender only some languages need, so a catalog without it is complete. */
export const onlySomeLanguages = (key: string) => key === "gender" || key.endsWith(".gender")
