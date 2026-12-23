import { data, defineResource, ErrorFormat, restService } from "@eskais/app-sdk"
import { defineQueryCodec, QueryPreset } from "@eskais/app-sdk/auth"
import { z } from "zod"

import { flag, text } from "@/components/ui/fields"

export const project = z.object({
  id: z.number(),
  name: z.string().min(1).max(120),
  archived: z.boolean().default(false),
})
export type Project = z.infer<typeof project>

type RequestHeaders = () => Promise<Record<string, string>>

export function services(origin = "", headers?: RequestHeaders) {
  const contract = {
    errorFormat: ErrorFormat.rest,
    query: defineQueryCodec({ preset: QueryPreset.rest }),
    ...(headers === undefined ? {} : { headers }),
  }
  return {
    projects: restService<Project, number>(`${origin}/api/projects`, contract),
  }
}

const browserServices = services()

export const projects = defineResource("projects", {
  one: "Project",
  other: "Projects",
  service: browserServices.projects,
  title: (row) => row.name,
  fields: {
    id: data(z.number()),
    name: text({ label: "Name", required: true, maxLength: 120, sortable: true, column: { link: true } }),
    archived: flag({ label: "Archived", filter: true }),
  },
})

export const resources = [projects] as const
