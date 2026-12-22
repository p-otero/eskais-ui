import { defineGuide, fill, follow, press, put } from "@/lib/guide"

const catalog = { path: "?demo=page-guide#/", title: "Catalog" }
const settings = { path: "?demo=page-guide#/settings", title: "Shop settings" }
const offer = { in: "New offer" }

const catalogGuides = [
  defineGuide({
    id: "new-offer",
    title: "Create an offer",
    page: catalog,
    steps: [
      press("New offer", { say: "Every offer starts here." }),
      fill("Name", { ...offer, say: "What customers will see in the shop.", example: "January sale" }),
      fill("Discount (%)", { ...offer, say: "From 1 to 90. It's usually 30 at most.", example: 20 }),
      put("Category", "textiles", { ...offer, text: "Textiles", say: "January is the month of textiles." }),
      fill("Starts on", { ...offer, say: "The day the discount applies from." }),
      press("Create offer", { ...offer, saves: true, say: "It's published as soon as you create it." }),
    ],
  }),
  defineGuide({
    id: "notify",
    title: "Notify customers",
    page: catalog,
    steps: [
      press("Notify customers", { say: "Before it sends anything, it shows how many people it reaches." }),
      press("Notify customers", { in: "Notify 1,284 customers?", saves: true, say: "It goes out when you press it." }),
    ],
  }),
  defineGuide({
    id: "warehouse",
    title: "Connect the warehouse",
    page: settings,
    steps: [
      follow("Settings", { page: catalog, say: "The warehouse is in the shop's settings." }),
      fill("Warehouse email", { in: "Warehouse", say: "Orders are sent here.", example: "orders@example.com" }),
      press("Save warehouse", { in: "Warehouse" }),
    ],
  }),
]

export { catalogGuides }
