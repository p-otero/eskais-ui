import { describe, expect, test } from "vitest"

import { defineLocale, msg } from "../../src/index.ts"
import { defineUpload, UploadIssueCode, UploadTransportKind } from "../../src/entry/files.ts"
import { UploadLabel } from "../../src/entry/files.ts"

const locale = defineLocale("en", {
  messages: {
    products: {
      imageType: "Image must be PNG, JPEG or WebP.",
      imageSize: "Image must be {max} or smaller.",
    },
  },
})

const productImage = defineUpload({
  accept: ["image/png", "image/jpeg", "image/webp"],
  maxSize: 2_000_000,
  maxFiles: 1,
  issues: { [UploadIssueCode.type]: msg("products.imageType"), [UploadIssueCode.size]: msg("products.imageSize") },
  transport: {
    kind: UploadTransportKind.raw,
    url: (_file, target) => `/api/products/${String(target)}/image`,
    read: (body) => body,
  },
})

describe("an upload's own sentences for a refused file", () => {
  test("the type and size refusals read as the contract words them, the limit given as {max}", () => {
    const gif = new File(["gif"], "logo.gif", { type: "image/gif" })
    const big = new File([new Uint8Array(2_000_001)], "huge.png", { type: "image/png" })
    const { accepted, rejected } = productImage.partition([gif, big], { locale })
    expect(accepted).toEqual([])
    expect(rejected.map((issue) => [issue.code, issue.message])).toEqual([
      [UploadIssueCode.type, "Image must be PNG, JPEG or WebP."],
      [UploadIssueCode.size, "Image must be 2 MB or smaller."],
    ])
  })

  test("issueOf after a transform uses the same sentence", () => {
    expect(productImage.issueOf(new Blob([new Uint8Array(2_000_001)]), { locale })?.message).toBe(
      "Image must be 2 MB or smaller.",
    )
  })

  test("a refusal without its own sentence keeps the catalog's", () => {
    const { rejected } = productImage.partition(
      [new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.png", { type: "image/png" })],
      { locale },
    )
    expect(rejected[0]?.code).toBe(UploadIssueCode.count)
    expect(rejected[0]?.message).not.toContain("products.")
  })
})

describe("an upload's own words and text alternative", () => {
  const labelled = defineUpload<string>({
    labels: { [UploadLabel.browse]: "Choose an image", [UploadLabel.remove]: msg("products.removeImage") },
    alt: (file) => msg("products.imageAlt", { name: file.name }),
    transport: { kind: UploadTransportKind.custom, send: (file) => Promise.resolve(file.name) },
  })
  const words = defineLocale("en", {
    messages: { products: { removeImage: "Remove image {name}", imageAlt: "Photo of {name}" } },
  })

  test("labelOf gives a message the file's name, and undefined where the upload has none", () => {
    expect(labelled.labelOf(UploadLabel.browse, { locale: words })).toBe("Choose an image")
    expect(labelled.labelOf(UploadLabel.remove, { name: "wing.png", locale: words })).toBe("Remove image wing.png")
    expect(labelled.labelOf(UploadLabel.retry, { name: "wing.png", locale: words })).toBeUndefined()
  })

  test("altOf reads the upload's alt in the locale, and undefined without one", () => {
    expect(labelled.altOf({ name: "wing.png" }, { locale: words })).toBe("Photo of wing.png")
    expect(productImage.altOf({ name: "wing.png" }, { locale: words })).toBeUndefined()
  })
})
