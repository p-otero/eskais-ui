import { DjBooth } from "@/components/ui/dj-booth"
import { useDjCrate, type DjLoop } from "@/components/ui/use-dj-crate"

const loops: readonly DjLoop[] = [
  { title: "Loop 01", bpm: 126, bars: 64, root: 57, seed: 0 },
  { title: "Loop 02", bpm: 124, bars: 64, root: 53, seed: 1 },
]

export default function DjBoothDemo() {
  const crate = useDjCrate(loops)
  return (
    <div className="w-full max-w-4xl">
      <DjBooth aria-label="DJ booth" crate={crate} camera="dj" voice={false} />
    </div>
  )
}
