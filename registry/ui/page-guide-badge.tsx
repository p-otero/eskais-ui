import { SignpostIcon } from "lucide-react"

/** The guides' own badge. */
function PageGuideBadge() {
  return (
    <span
      aria-hidden
      data-slot="page-guide-badge"
      className="inline-flex size-control-sm shrink-0 items-center justify-center rounded-full border border-info-border bg-info-soft text-info-soft-foreground"
    >
      <SignpostIcon className="size-4" />
    </span>
  )
}

export { PageGuideBadge }
