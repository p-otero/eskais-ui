"use client"

import { useId, type ReactNode } from "react"

import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"

type DetailTab<T> = { id: string; label: string; content: (row: T) => ReactNode }

type DetailTabsProps<T> = {
  tabs: readonly DetailTab<T>[]
  current: string | undefined
  onChoose: (tab: string) => void
  row: T
}

/** A record page's tabs. One alone is a section with a heading: there's nothing to switch between. */
function DetailTabs<T>({ tabs, current, onChoose, row }: DetailTabsProps<T>) {
  const headingId = useId()
  const [only, ...others] = tabs
  if (only === undefined) return null
  if (others.length === 0)
    return (
      <section data-slot="resource-detail-section" aria-labelledby={headingId} className="flex flex-col gap-items">
        <h2 id={headingId} className="text-title">
          {only.label}
        </h2>
        {only.content(row)}
      </section>
    )
  return (
    <Tabs
      value={current}
      onValueChange={(tab) => {
        onChoose(String(tab))
      }}
    >
      <TabsList>
        {tabs.map((tab) => (
          <TabsTab key={tab.id} value={tab.id}>
            {tab.label}
          </TabsTab>
        ))}
      </TabsList>
      {tabs.map((tab) => (
        <TabsPanel key={tab.id} value={tab.id}>
          {tab.content(row)}
        </TabsPanel>
      ))}
    </Tabs>
  )
}

export { DetailTabs }
export type { DetailTab }
