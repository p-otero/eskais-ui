"use client"

import { problemDetailError } from "@eskais/app-sdk"
import { type Upload } from "@eskais/app-sdk/files"
import { useDataLayer, useErrorText } from "@eskais/app-sdk/react"
import { writeRow } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "next-intl"

import { ResourceUpload } from "@/components/ui/resource-upload"
import { toast } from "@/components/ui/toast"

import { product, type Product } from "./schemas"

export function ProductImage({ product: row, upload }: { product: Product; upload: Upload<Product> }) {
  const t = useTranslations("app.products")
  const client = useQueryClient()
  const errorText = useErrorText()
  const { errors } = useDataLayer()
  const remove = async () => {
    const response = await fetch(`/api/products/${String(row.id)}/image`, { method: "DELETE" })
    if (!response.ok) throw await problemDetailError(response)
    const resource = upload.options.resource?.()
    if (resource) writeRow(client, resource, product.parse(await response.json()))
  }
  return (
    <ResourceUpload
      upload={upload}
      target={row.id}
      value={row.imageUrl ? row : undefined}
      onValueChange={(next) => {
        if (next === undefined) void remove().catch((error: unknown) => toast.error(errorText(errors.classify(error))))
      }}
      label={t("image")}
      image
      alt={() => row.name}
    />
  )
}
