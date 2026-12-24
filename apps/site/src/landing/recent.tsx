import { Link } from "@/components/ui/link"

import { followTo } from "../router"
import { repositoryUrl } from "../site"

// Spec: the line these came in, written by hand with the list, so a patch or the next line never claims them.
const line = "0.5"

const recent = [
  { name: "Event calendar", route: "/docs/components/event-calendar" },
  { name: "Node canvas", route: "/docs/components/node-canvas" },
  { name: "Process recorder", route: "/docs/components/process-recorder" },
  { name: "Page guide", route: "/docs/components/page-guide" },
  { name: "Page copilot", route: "/docs/components/page-copilot" },
  { name: "DJ booth", route: "/docs/components/dj-booth" },
  { name: "Morph", route: "/docs/components/morph" },
  { name: "Range histogram", route: "/docs/components/range-histogram" },
  { name: "JSON editor", route: "/docs/components/json-viewer" },
  { name: "App SDK 0.13", route: "/docs/app-sdk" },
]

function Recent() {
  return (
    <section
      id="recent"
      aria-labelledby="recent-title"
      className="flex flex-wrap items-baseline gap-x-group gap-y-items border-t py-group"
    >
      <h2 id="recent-title" className="font-mono text-caption tracking-meta text-muted-foreground uppercase">
        New in {line}
      </h2>
      <ul className="flex flex-wrap items-baseline gap-x-inline gap-y-items text-body">
        {recent.map((item, index) => (
          <li key={item.route} className="flex items-baseline gap-x-inline">
            {index > 0 && (
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>
            )}
            <Link variant="nav" {...followTo(item.route)}>
              {item.name}
            </Link>
          </li>
        ))}
      </ul>
      <Link variant="muted" external href={`${repositoryUrl}/releases?q=${line}`} className="ms-auto text-body-sm">
        Changelog
      </Link>
    </section>
  )
}

export { Recent }
