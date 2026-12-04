import { Align, ColumnKind, defineImport, defineResource, ImportMode, MobileSlot, SortDirection } from "@eskais/app-sdk"
import { BoxIcon } from "lucide-react"

import { product, type Product } from "./schemas"
import { productService } from "./services"
import { productPhoto } from "./uploads"

export const products = defineResource<Product>()({
  key: "products",
  icon: BoxIcon,
  schema: product,
  service: productService,
  title: (row) => row.name,
  description: (row) => row.sku,
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "sku", mobile: MobileSlot.description },
    {
      key: "price",
      as: ColumnKind.currency,
      align: Align.end,
      sortable: true,
      mobile: MobileSlot.meta,
    },
    { key: "stock", as: ColumnKind.number, align: Align.end, sortable: true },
    { key: "updatedAt", as: ColumnKind.relativeTime },
  ],
  fields: [{ key: "name" }, { key: "sku" }, { key: "price" }, { key: "stock" }, { key: "image", upload: productPhoto }],
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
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
