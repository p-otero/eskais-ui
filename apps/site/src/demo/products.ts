import { Align, defineResource, MobileSlot, SortDirection } from "@eskais/app-sdk"
import { defineImport, ImportMode } from "@eskais/app-sdk/files"
import { BoxIcon } from "lucide-react"

import { datetime, file, money, number, text } from "@/components/ui/fields"

import { writes } from "./permissions"
import { product, type Product } from "./schemas"
import { productService } from "./services"
import { productPhoto } from "./uploads"

export const products = defineResource<Product>()("products", {
  one: "Product",
  other: "Products",
  schema: product,
  service: productService,
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({
      label: "Product",
      required: true,
      maxLength: 80,
      sortable: true,
      column: { mobile: MobileSlot.title },
    }),
    sku: text({
      label: "SKU",
      required: true,
      minLength: 3,
      maxLength: 20,
      column: { mobile: MobileSlot.description },
    }),
    price: money({
      label: "Price",
      required: true,
      min: 0,
      sortable: true,
      column: { align: Align.end, mobile: MobileSlot.meta },
    }),
    stock: number({
      label: "In stock",
      required: true,
      integer: true,
      min: 0,
      sortable: true,
      column: { align: Align.end },
    }),
    updatedAt: datetime({ label: "Updated", readOnly: true, relative: true }),
    image: file({ label: "Photo", column: false, upload: productPhoto }),
  },
  can: { create: writes, update: writes, remove: writes, import: writes },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  icon: BoxIcon,
  description: (row) => row.sku,
  audit: { updatedAt: "updatedAt" },
})

/**
 * The supplier's price list, from CSV or Excel: a row whose SKU exists updates that product, a new SKU adds one.
 * Spanish headers match too.
 */
export const productImport = defineImport(products, {
  match: {
    SKU: "sku",
    Nombre: "name",
    Product: "name",
    Precio: "price",
    Existencias: "stock",
  },
  mode: ImportMode.upsert,
  key: "sku",
  fields: ["sku", "name", "price", "stock"],
})
