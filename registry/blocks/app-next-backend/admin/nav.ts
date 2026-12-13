import { defineNav, navItem } from "@eskais/app-sdk"

import { resources } from "./resources"

export const nav = defineNav({
  items: resources.map((resource) => navItem(resource)),
})
