import { useState } from "react"

import { Field, FieldLabel } from "@/components/ui/field"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

const Layout = { board: "board", table: "table", list: "list" } as const
type Layout = (typeof Layout)[keyof typeof Layout]

export default function SegmentedControlDemo() {
  const [layout, setLayout] = useState<Layout>(Layout.board)
  return (
    <Field>
      <FieldLabel>Layout</FieldLabel>
      <SegmentedControl value={layout} onValueChange={(next) => next && setLayout(next)}>
        <SegmentedControlIndicator />
        <SegmentedControlItem value="board">Board</SegmentedControlItem>
        <SegmentedControlItem value="table">Table</SegmentedControlItem>
        <SegmentedControlItem value="list">List</SegmentedControlItem>
      </SegmentedControl>
    </Field>
  )
}
