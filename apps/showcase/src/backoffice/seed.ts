import type { Country, Product, Tag } from "./schemas"

export const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "España" },
  { id: 33, code: "FR", name: "Francia" },
  { id: 351, code: "PT", name: "Portugal" },
  { id: 49, code: "DE", name: "Alemania" },
  { id: 39, code: "IT", name: "Italia" },
]

export const seedTags: Tag[] = [
  { id: 1, name: "Urgente" },
  { id: 2, name: "Regalo" },
  { id: 3, name: "Mayorista" },
  { id: 4, name: "Revisar" },
]

export const seedProducts: Product[] = [
  { id: 1, name: "Silla Nórdica", price: 89 },
  { id: 2, name: "Mesa de roble", price: 420 },
  { id: 3, name: "Lámpara de pie", price: 129 },
  { id: 4, name: "Estantería modular", price: 260 },
  { id: 5, name: "Alfombra de lana", price: 199 },
  { id: 6, name: "Cojín de lino", price: 24 },
]

export const cities = ["Madrid", "Lisboa", "Lyon", "Bolonia", "Múnich", "Valencia"]
