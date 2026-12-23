import { ZoomPan } from "@/components/ui/zoom-pan"

const aisles = ["A", "B", "C", "D", "E", "F"]
const bays = Array.from({ length: 12 }, (_, at) => at + 1)

export default function ZoomPanDemo() {
  return (
    <ZoomPan label="Warehouse floor" defaultViewport={{ x: 16, y: 16, zoom: 0.75 }} className="h-96 w-full">
      <div className="grid w-max gap-group p-inset-surface">
        {aisles.map((aisle) => (
          <div key={aisle} className="flex items-center gap-items">
            <span className="w-8 text-title-sm text-muted-foreground">{aisle}</span>
            {bays.map((bay) => (
              <span
                key={bay}
                className="grid size-16 place-items-center rounded-(--control-radius) border border-border bg-muted text-caption font-mono"
              >
                {aisle}
                {bay}
              </span>
            ))}
          </div>
        ))}
      </div>
    </ZoomPan>
  )
}
