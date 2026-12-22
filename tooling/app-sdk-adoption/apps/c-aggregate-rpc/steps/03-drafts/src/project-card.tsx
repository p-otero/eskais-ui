import { useState } from "react"

import { call, type Project } from "./api"
import { useUpdateDraft } from "./use-update-draft"

export function ProjectCard({
  project,
  onChanged,
  onError,
}: {
  project: Project
  onChanged: () => Promise<void>
  onError: (message: string) => void
}) {
  const [draft, setDraft] = useUpdateDraft(project.id)
  const [busy, setBusy] = useState(false)

  const run = async (name: string, args: Record<string, unknown>, after?: () => void) => {
    setBusy(true)
    try {
      await call(name, { projectId: project.id, ...args })
      after?.()
      await onChanged()
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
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
      <button type="button" disabled={busy} onClick={() => void run("postUpdate", { text: draft }, () => setDraft(""))}>
        Post update to {project.name}
      </button>
      <button type="button" disabled={busy} onClick={() => void run("archiveProject", {})}>
        Archive {project.name}
      </button>
    </li>
  )
}
