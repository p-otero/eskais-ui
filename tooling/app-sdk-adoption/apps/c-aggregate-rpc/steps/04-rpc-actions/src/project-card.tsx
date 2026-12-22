import { useAction } from "@eskais/app-sdk/react"

import { archiveProject, postUpdate } from "./actions"
import type { Project } from "./api"
import { useUpdateDraft } from "./use-update-draft"

export function ProjectCard({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const [draft, setDraft] = useUpdateDraft(project.id)
  const archive = useAction(archiveProject)
  const post = useAction(postUpdate)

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
        disabled={post.isPending}
        onClick={() =>
          void post.run({ projectId: project.id, text: draft }).then((result) => {
            if (!result.ok) return
            setDraft("")
            return onChanged()
          })
        }
      >
        Post update to {project.name}
      </button>
      <button
        type="button"
        disabled={archive.isPending}
        onClick={() =>
          void archive.run({ projectId: project.id }).then((result) => (result.ok ? onChanged() : undefined))
        }
      >
        Archive {project.name}
      </button>
    </li>
  )
}
