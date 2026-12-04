import { Suspense, type ReactNode } from "react"

import { Skeleton } from "@/components/ui/skeleton"

import { H3, P, Pre } from "../../docs/prose"

type Example = { title: string; lead: string; code: string }

function Gallery({ id, title, examples }: { id: string; title: string; examples: readonly Example[] }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-group">
      <H3 id={id}>{title}</H3>
      {examples.map((example) => (
        <div key={example.title} className="flex flex-col gap-items">
          <P>{example.lead}</P>
          <Pre code={example.code} title={example.title} />
        </div>
      ))}
    </section>
  )
}

function LivePreview({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-items rounded-surface border p-inset-surface">
      <Suspense fallback={<Skeleton className="h-24 w-full" />}>{children}</Suspense>
    </section>
  )
}

export { Gallery, LivePreview }
export type { Example }
