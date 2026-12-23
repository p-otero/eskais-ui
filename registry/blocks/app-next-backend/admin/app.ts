import { defineApp } from "@eskais/app-sdk"

import { locale } from "./messages"
import { resources } from "./resources"

// Spec: the server and the browser decide with this one app. Every signed-in account reads and writes every resource;
// give a resource or an action `can: ({ has }) => has(Permission.x)` and the app `permissions` to narrow it.
export const app = defineApp({
  resources,
  locales: [locale],
})
