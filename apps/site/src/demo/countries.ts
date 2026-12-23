import { defineResource, Hidden } from "@eskais/app-sdk"
import { GlobeIcon } from "lucide-react"

import { number, text } from "@/components/ui/fields"

import { countryService } from "./services"

export const countries = defineResource("countries", {
  one: "Country",
  other: "Countries",
  icon: GlobeIcon,
  service: countryService,
  title: (row) => row.name,
  description: (row) => row.code,
  fields: {
    id: number(),
    code: text({ label: "Code" }),
    name: text({ label: "Name" }),
  },
  can: { create: Hidden, update: Hidden, remove: Hidden },
  staleTime: 60 * 60_000,
})
