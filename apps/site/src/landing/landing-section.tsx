import type { ComponentProps, ReactNode } from "react"

import { cn } from "@/lib/utils"

type LandingSectionProps = Omit<ComponentProps<"section">, "title"> & {
  id: string
  /** The section's place on the page, shown above the title as `01`. */
  number?: number
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}

const sectionNumber = (number: number) => String(number).padStart(2, "0")

function LandingSection({
  id,
  number,
  title,
  description,
  actions,
  className,
  children,
  ...props
}: LandingSectionProps) {
  const titleId = `${id}-title`
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={cn("flex flex-col gap-section border-t pt-group pb-section", className)}
      {...props}
    >
      <header className="grid grid-cols-12 gap-x-section gap-y-group max-lg:grid-cols-1">
        <div className="col-span-7 flex flex-col gap-items max-lg:col-span-1">
          {number !== undefined && (
            <span className="font-mono text-caption text-muted-foreground tabular-nums" aria-hidden="true">
              {sectionNumber(number)}
            </span>
          )}
          <h2 id={titleId} data-slot="landing-section-title" className="text-balance">
            {title}
          </h2>
        </div>
        {(description !== undefined || actions !== undefined) && (
          <div className="col-span-5 flex flex-col gap-group self-end max-lg:col-span-1">
            {description !== undefined && (
              <div className="text-body text-pretty text-muted-foreground">{description}</div>
            )}
            {actions !== undefined && <div className="flex flex-wrap items-center gap-items">{actions}</div>}
          </div>
        )}
      </header>
      {children}
    </section>
  )
}

export { LandingSection, sectionNumber }
