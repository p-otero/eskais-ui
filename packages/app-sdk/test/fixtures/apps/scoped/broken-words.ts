import { defineWords } from "../../../../src/index.ts"

export const late = defineWords("late", { title: String(Reflect.get(globalThis, "document").title) })
