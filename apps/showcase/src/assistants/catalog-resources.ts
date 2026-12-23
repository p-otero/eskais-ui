import {
  ActionScope,
  Align,
  ChoiceLook,
  defineAction,
  defineLocale,
  defineResource,
  defineValues,
  memoryService,
  MoneyUnits,
  msg,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  TextFormat,
} from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { z } from "zod"

import { choice, date, flag, money, number, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import messages from "./catalog-messages.json"

const locale = defineLocale("en", { base: en, messages })

const categories = defineValues({ seating: "Seating", tables: "Tables", lighting: "Lighting", textiles: "Textiles" })
const productStatus = defineValues({
  available: { label: "Available", tone: Tone.success },
  paused: { label: "Paused", tone: Tone.warning },
  soldOut: { label: "Sold out", tone: Tone.neutral },
})

const productSchema = z.object({
  id: z.number(),
  name: z.string().min(1),
  category: z.enum(categories.values),
  price: z.number().min(0),
  cost: z.number(),
  stock: z.number().int().min(0),
  status: z.enum(productStatus.values),
  featured: z.boolean(),
  note: z.string().optional(),
})

const offerSchema = z.object({
  id: z.number(),
  name: z.string().min(1),
  discount: z.number().int().min(1).max(90),
  category: z.enum(categories.values),
  startsOn: z.iso.date().optional(),
})

type Product = z.infer<typeof productSchema>
type Offer = z.infer<typeof offerSchema>

const furniture: [name: string, category: Product["category"], price: number, cost: number, stock: number][] = [
  ["Nordic chair", "seating", 89, 48, 34],
  ["Oak table", "tables", 420, 250, 8],
  ["Floor lamp", "lighting", 129, 61, 17],
  ["High stool", "seating", 64, 30, 0],
  ["Linen cushion", "textiles", 24, 9, 120],
  ["Alma armchair", "seating", 345, 190, 5],
  ["Wool rug", "textiles", 199, 110, 0],
  ["Luna wall light", "lighting", 58, 22, 41],
  ["Side table", "tables", 95, 47, 12],
  ["Pine bench", "seating", 140, 78, 9],
  ["Blackout curtain", "textiles", 72, 31, 26],
  ["Desk lamp", "lighting", 46, 19, 33],
  ["Nube desk", "tables", 310, 180, 6],
  ["Cotton throw", "textiles", 39, 15, 58],
  ["Folding chair", "seating", 32, 14, 75],
  ["Pendant light", "lighting", 176, 88, 11],
]

const productRows: Product[] = furniture.map(([name, category, price, cost, stock], index) => ({
  id: index + 1,
  name,
  category,
  price,
  cost,
  stock,
  status: stock === 0 ? productStatus.values.soldOut : productStatus.values.available,
  featured: index % 5 === 0,
}))

const euros = new Intl.NumberFormat("en", { style: "currency", currency: "EUR" })

function refusePriceUnderCost(price: number, cost: number) {
  if (price >= cost) return
  const message = `The price can't go under the cost, ${euros.format(cost)}.`
  throw new ServiceFailure(
    serviceError(ServiceErrorKind.validation, message, { status: 422, fields: [{ path: "price", message }] }),
  )
}

function productService() {
  const memory = memoryService(productSchema, { rows: productRows, latency: [90, 220] })
  return {
    ...memory,
    update: async (...args: Parameters<typeof memory.update>) => {
      const [id, patch] = args
      const { cost } = memory.rows().find((row) => row.id === id) ?? { cost: 0 }
      if (patch.price !== undefined && patch.price < cost) {
        await memory.get(id, args[2])
        refusePriceUnderCost(patch.price, cost)
      }
      return memory.update(...args)
    },
  }
}

const products = defineResource<Product>()("products", {
  one: "Product",
  other: "Products",
  schema: productSchema,
  service: productService(),
  title: (product) => product.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, sortable: true }),
    category: choice(categories, { label: "Category", required: true, look: ChoiceLook.text }),
    price: money({
      label: "Price",
      currency: "EUR",
      units: MoneyUnits.major,
      required: true,
      min: 0,
      column: { align: Align.end, editable: true },
    }),
    stock: number({
      label: "Stock",
      required: true,
      integer: true,
      min: 0,
      column: { align: Align.end, editable: true },
    }),
    status: choice(productStatus, { label: "Status", required: true, column: { editable: true } }),
    featured: flag({ label: "Featured on the home page", column: false }),
    note: text({ label: "Internal note", format: TextFormat.multiline, column: false, form: { colSpan: 2 } }),
  },
})

const offers = defineResource<Offer>()("offers", {
  one: "Offer",
  other: "Offers",
  schema: offerSchema,
  service: memoryService(offerSchema, {
    rows: [{ id: 1, name: "January sale", discount: 20, category: "textiles", startsOn: "2027-01-07" }],
    latency: [90, 220],
  }),
  title: (offer) => offer.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    discount: number({ label: "Discount (%)", required: true, integer: true, min: 1, max: 90 }),
    category: choice(categories, { label: "Category", required: true }),
    startsOn: date({ label: "Starts on" }),
  },
})

const notifyCustomers = defineAction(products, {
  id: "products.notify",
  label: "Notify customers",
  scope: ActionScope.global,
  confirm: {
    tone: Tone.destructive,
    title: msg("products.notifyTitle"),
    description: msg("products.notifyDescription"),
  },
  run: () => new Promise<void>((resolve) => setTimeout(resolve, 300)),
  success: msg("products.notified"),
})

export { locale, notifyCustomers, offers, products }
export type { Offer, Product }
