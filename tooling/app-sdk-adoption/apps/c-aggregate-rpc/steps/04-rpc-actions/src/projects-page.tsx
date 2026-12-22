import { NoticeTone, useFeedback } from "@eskais/app-sdk/react"

import { ProjectCard } from "./project-card"
import { ThemeToggle } from "./theme-toggle"
import { useAppState } from "./use-app-state"

export function ProjectsPage() {
  const { state, error, refresh } = useAppState()
  const notices = useFeedback()
  return (
    <main>
      <header>
        <h1>Projects</h1>
        <ThemeToggle />
        <button type="button" onClick={() => void refresh()}>
          Refresh
        </button>
      </header>
      {error === undefined ? null : <p role="alert">{error}</p>}
      {notices.map((notice) => (
        <p key={notice.id} role={notice.tone === NoticeTone.error ? "alert" : "status"}>
          {notice.title}
        </p>
      ))}
      {state === undefined ? (
        <p>Loading…</p>
      ) : (
        <ul aria-label="Projects">
          {state.projects.map((project) => (
            <ProjectCard key={project.id} project={project} onChanged={refresh} />
          ))}
        </ul>
      )}
    </main>
  )
}
