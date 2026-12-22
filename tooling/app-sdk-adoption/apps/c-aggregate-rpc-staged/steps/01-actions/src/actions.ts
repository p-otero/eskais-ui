import { defineAction, defineApp } from "@eskais/app-sdk"

import { call, type Project } from "./api"

export const postUpdate = defineAction<Project>()({
  id: "projects.postUpdate",
  run: (row, input: { text: string }) => call("postUpdate", { projectId: row.id, text: input.text }),
})

export const archiveProject = defineAction<Project>()({
  id: "projects.archive",
  run: (row) => call("archiveProject", { projectId: row.id }),
})

export const app = defineApp({ actions: [postUpdate, archiveProject] })

export const me = app.as(null)
