import { defineQueryCodec, defineResource, ErrorFormat, QueryPreset, restService } from "@eskais/app-sdk"
import { z } from "zod"

import { tenants } from "./tenant"

export const project = z.object({
  id: z.number(),
  name: z.string().min(1).max(120),
})
export type Project = z.infer<typeof project>

type RequestHeaders = () => Promise<Record<string, string>>

export function services(origin = "", headers?: RequestHeaders) {
  const contract = {
    errorFormat: ErrorFormat.rest,
    query: defineQueryCodec({ preset: QueryPreset.rest }),
    tenant: tenants,
    ...(headers === undefined ? {} : { headers }),
  }
  return {
    projects: restService<Project, number>(`${origin}/api/projects`, contract),
  }
}

const browserServices = services()

export const projects = defineResource<Project>()({
  key: "projects",
  label: { one: "Project", other: "Projects" },
  schema: project,
  service: browserServices.projects,
  title: (row) => row.name,
  columns: [{ key: "name", sortable: true }],
  fields: [{ key: "name" }],
})

export const resources = [projects] as const
