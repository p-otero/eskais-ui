import { defineResource, ResourceAction, restService } from "@eskais/app-sdk"
import { GlobeIcon } from "lucide-react"

import { country, type Country } from "./schemas"

export const countries = defineResource<Country>()({
  key: "countries",
  icon: GlobeIcon,
  schema: country,
  service: restService<Country, number>("/api/countries", { batch: true }),
  title: (row) => row.name,
  description: (row) => row.code,
  can: (action) => action === ResourceAction.list || action === ResourceAction.get,
  staleTime: 60 * 60_000,
})
