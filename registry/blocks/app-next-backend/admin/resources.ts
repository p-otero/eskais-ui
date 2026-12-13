import { defineQueryCodec, defineResource, ErrorFormat, FilterKind, QueryPreset, restService } from "@eskais/app-sdk"
import { z } from "zod"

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

export const projects = defineResource<Project>()({
  key: "projects",
  schema: project,
  service: browserServices.projects,
  title: (row) => row.name,
  columns: [{ key: "name", sortable: true, link: true }, { key: "archived" }],
  fields: [{ key: "name" }, { key: "archived" }],
  filters: [{ key: "archived", as: FilterKind.checkbox }],
})

export const resources = [projects] as const
