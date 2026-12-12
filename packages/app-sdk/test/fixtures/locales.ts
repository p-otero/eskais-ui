import { defineLocale } from "../../src/index.ts"
import es from "../../locales/es.json"

/** The package's Spanish, for tests that read what a screen says. */
export const spanish = defineLocale("es", { base: es })
