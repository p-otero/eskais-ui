"use client"

import type { ReactNode } from "react"

import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"

type DetailTab<T> = { id: string; label: string; content: (row: T) => ReactNode }

type DetailTabsProps<T> = {
  tabs: readonly DetailTab<T>[]
  current: string | undefined
  onChoose: (tab: string) => void
  row: T
}

/** A part of a record's page under a heading of its own, always in view. */
function DetailPart({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section data-slot="resource-detail-section" className="flex flex-col gap-items">
      <h2 className="text-title">{label}</h2>
      {children}
    </section>
  )
}

/** A record page's tabs. One alone is a section with a heading: there's nothing to switch between. */
function DetailTabs<T>({ tabs, current, onChoose, row }: DetailTabsProps<T>) {
  const [only, ...others] = tabs
  if (only === undefined) return null
  if (others.length === 0) return <DetailPart label={only.label}>{only.content(row)}</DetailPart>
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

export { DetailPart, DetailTabs }
export type { DetailTab }
