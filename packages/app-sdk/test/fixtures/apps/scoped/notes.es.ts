import { translate } from "../../../../src/index.ts"
import { archive, notes } from "./app.ts"
import { density, preferences } from "./words.ts"

export default [
  translate(notes, "es", {
    one: "Nota",
    other: "Notas",
    fields: { title: { label: "Título", description: "Lo que enseña la lista." } },
    newRows: "Nuevas",
  }),
  translate(archive, "es", { label: "Archivar", success: "Archivada" }),
  translate(density, "es", { cosy: "Cómoda", tight: "Densa" }),
  translate(preferences, "es", { title: "Preferencias", fields: { rows: "Filas" } }),
]
