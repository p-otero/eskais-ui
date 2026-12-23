import { Badge } from "@/components/ui/badge"

/** Several values in a cell, one badge each. */
function CellBadges({ items, label }: { items: readonly string[]; label?: string }) {
  return (
    <span className="flex flex-wrap gap-inline" aria-label={label}>
      {items.map((item) => (
        <Badge key={item} variant="secondary">
          {item}
        </Badge>
      ))}
    </span>
  )
}

export { CellBadges }
