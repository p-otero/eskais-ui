import { useState } from "react"

import { ProjectCard } from "./project-card"
import { ThemeToggle } from "./theme-toggle"
import { useAppState } from "./use-app-state"

export function ProjectsPage() {
  const { state, error, refresh } = useAppState()
  const [failure, setFailure] = useState<string>()
  const changed = async () => {
    setFailure(undefined)
    await refresh()
  }
  return (
    <main>
      <header>
        <h1>Projects</h1>
        <ThemeToggle />
        <button type="button" onClick={() => void refresh()}>
          Refresh
        </button>
      </header>
      {(failure ?? error) === undefined ? null : <p role="alert">{failure ?? error}</p>}
      {state === undefined ? (
        <p>Loading…</p>
      ) : (
        <ul aria-label="Projects">
          {state.projects.map((project) => (
            <ProjectCard key={project.id} project={project} onChanged={changed} onError={setFailure} />
          ))}
        </ul>
      )}
    </main>
  )
}
