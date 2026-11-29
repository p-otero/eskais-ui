import { useState } from "react"

import { SetTable, type SetTableColumn, type SetTableSet, type SetTableText } from "@/components/ui/set-table"

const columns: SetTableColumn[] = [
  { id: "weight", label: "Weight", unit: "kg", min: 0, step: 2.5 },
  { id: "reps", label: "Reps", min: 0, inputMode: "numeric" },
]

const text: SetTableText = {
  set: "Set",
  done: "Done",
  row: ({ number, kind }) => (kind === undefined ? `Set ${String(number)}` : `Set ${String(number)}, ${kind}`),
  cell: (row, column) => `${row}, ${column.toLowerCase()}`,
  complete: (row) => `${row}, done`,
  previous: (value) => `Previous: ${value}`,
  repeat: "Repeat last",
  increase: (cell) => `Increase ${cell}`,
  decrease: (cell) => `Decrease ${cell}`,
  add: "Add set",
  remove: (row) => `Remove ${row}`,
  removeConfirm: "Deletes one row and its values",
  removed: (row) => `${row} removed`,
  undo: "Undo",
  added: (row) => `${row} added`,
  restored: (row) => `${row} is back`,
  missing: (row, missing) => `${row} needs ${missing.join(", ")}`,
}

const firstSets: SetTableSet[] = [
  { id: "1", kind: "warmUp", values: { weight: 40, reps: 10 }, done: true },
  { id: "2", values: { weight: 62.5, reps: 8 }, done: false, previous: { weight: 60, reps: 8 } },
  { id: "3", values: { weight: null, reps: null }, done: false, previous: { weight: 60, reps: 7 } },
]

export default function SetTableDemo() {
  const [sets, setSets] = useState(firstSets)

  return (
    <SetTable
      label="Bench press sets"
      className="w-full max-w-sm"
      locale="en"
      sets={sets}
      columns={columns}
      kinds={{ warmUp: "Warm-up" }}
      text={text}
      createSet={(previous) => ({
        id: String(Math.max(0, ...sets.map((set) => Number(set.id))) + 1),
        values: { weight: null, reps: null },
        done: false,
        previous: previous?.done ? previous.values : previous?.previous,
      })}
      onSetsChange={setSets}
    />
  )
}
