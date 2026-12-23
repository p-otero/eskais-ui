function tidy(text: string) {
  return text.replace(/\s+/g, " ").trim()
}

/** Whether two texts read the same, whatever their case and spacing. Nothing and empty are the same too. */
function same(a: string | undefined, b: string | undefined) {
  return tidy(a ?? "").toLocaleLowerCase() === tidy(b ?? "").toLocaleLowerCase()
}

/** Replaces `from` where it stands as whole words: the row "1" isn't in "10". */
function swapWords(text: string, from: string, to: string) {
  if (from === "") return text
  const escaped = from.replace(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)
  return text.replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${escaped}(?![\p{L}\p{N}])`, "gu"), () => to)
}

/** A control's name in the middle of a sentence: "Price" is "price", and "VAT rate" stays. */
function midSentence(text: string) {
  return /^\p{Lu}\p{Ll}/u.test(text) ? `${text.charAt(0).toLocaleLowerCase()}${text.slice(1)}` : text
}

export { midSentence, same, swapWords, tidy }
