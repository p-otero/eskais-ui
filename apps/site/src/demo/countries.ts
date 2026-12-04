import { defineResource, ResourceAction } from "@eskais/app-sdk"
import { GlobeIcon } from "lucide-react"

import { country, type Country } from "./schemas"
import { countryService } from "./services"

export const countries = defineResource<Country>()({
  key: "countries",
  icon: GlobeIcon,
  schema: country,
  service: countryService,
  title: (row) => row.name,
  description: (row) => row.code,
  can: (action) => action === ResourceAction.list || action === ResourceAction.get,
  staleTime: 60 * 60_000,
})
