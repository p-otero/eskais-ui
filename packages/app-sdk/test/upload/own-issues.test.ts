import { describe, expect, test } from "vitest"

import { defineLocale, defineUpload, msg, UploadIssueCode, UploadTransportKind } from "../../src/index.ts"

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
    const { accepted, rejected } = productImage.check([gif, big], { locale })
    expect(accepted).toEqual([])
    expect(rejected.map((issue) => [issue.code, issue.message])).toEqual([
      [UploadIssueCode.type, "Image must be PNG, JPEG or WebP."],
      [UploadIssueCode.size, "Image must be 2 MB or smaller."],
    ])
  })

  test("checkSize after a transform uses the same sentence", () => {
    expect(productImage.checkSize(new Blob([new Uint8Array(2_000_001)]), { locale })?.message).toBe(
      "Image must be 2 MB or smaller.",
    )
  })

  test("a refusal without its own sentence keeps the catalog's", () => {
    const { rejected } = productImage.check(
      [new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.png", { type: "image/png" })],
      { locale },
    )
    expect(rejected[0]?.code).toBe(UploadIssueCode.count)
    expect(rejected[0]?.message).not.toContain("products.")
  })
})
