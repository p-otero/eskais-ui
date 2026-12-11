import { Link } from "@/components/ui/link"

import { releaseTag, version } from "../release"
import { followTo } from "../router"
import { repositoryUrl } from "../site"

const recent = [
  { name: "Agent chat", route: "/docs/components/conversation" },
  { name: "Terminal", route: "/docs/components/terminal" },
  { name: "Shell", route: "/docs/components/shell" },
  { name: "Dialog maximize", route: "/docs/components/dialog" },
  { name: "Lint rules", route: "/docs/installation#lint" },
]

function Recent() {
  return (
    <section
      id="recent"
      aria-labelledby="recent-title"
      className="flex flex-wrap items-baseline gap-x-group gap-y-items border-t py-group"
    >
      <h2 id="recent-title" className="font-mono text-caption tracking-meta text-muted-foreground uppercase">
        New in v{version}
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
      <Link
        variant="muted"
        external
        href={`${repositoryUrl}/releases/tag/${releaseTag}`}
        className="ms-auto text-body-sm"
      >
        Changelog
      </Link>
    </section>
  )
}

export { Recent }
