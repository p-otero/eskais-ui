import type { ActionResult } from "@eskais/app-sdk"
import { useState } from "react"

import { archiveProject, me, postUpdate } from "./actions"
import type { Project } from "./api"
import { useDraft } from "./use-draft"

export function ProjectCard({
  project,
  onChanged,
  onError,
}: {
  project: Project
  onChanged: () => Promise<void>
  onError: (message: string) => void
}) {
  const [draft, setDraft] = useDraft(project.id)
  const [busy, setBusy] = useState(false)

  const run = async (step: () => Promise<ActionResult<unknown>>, after?: () => void) => {
    setBusy(true)
    const result = await step()
    setBusy(false)
    if (!result.ok) {
      onError(result.message)
      return
    }
    after?.()
    await onChanged()
  }

  return (
    <li>
      <h2>{project.name}</h2>
      <p>{project.openTasks === 1 ? "1 open task" : `${String(project.openTasks)} open tasks`}</p>
      {project.lastUpdate === null ? null : <p>Last update: {project.lastUpdate}</p>}
      <label>
        Update for {project.name}
        <textarea value={draft} onChange={(event) => setDraft(event.target.value)} />
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(
            () => me.run(postUpdate, { on: project, input: { text: draft } }),
            () => setDraft(""),
          )
        }
      >
        Post update to {project.name}
      </button>
      <button type="button" disabled={busy} onClick={() => void run(() => me.run(archiveProject, { on: project }))}>
        Archive {project.name}
      </button>
    </li>
  )
}
