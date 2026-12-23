import { HandIcon, PlayIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { DjBooth } from "@/components/ui/dj-booth"
import { createDjBoothController } from "@/components/ui/dj-booth-primitive"

import { paintEskais } from "../../../showcase/src/instruments/dj-booth-marks"
import { boothLabel, useBoothMix } from "../../../showcase/src/instruments/use-booth-mix"
import { agent } from "../agent"

/** The booth on the landing: a press starts the sound, for the demo mix or for the person's own hands. */
export default function DjBoothDemo() {
  const controller = useMemo(() => createDjBoothController(), [])
  const mix = useBoothMix(agent)
  const [begun, setBegun] = useState(false)
  const pressing = mix.crate.length === 0

  const begin = () => {
    controller.power()
    setBegun(true)
  }

  return (
    <div className="relative size-full">
      <DjBooth
        aria-label={boothLabel}
        crate={mix.crate}
        controller={controller}
        room="tiles"
        roomMarks={paintEskais}
        voice={false}
        mixer={mix.mixing ? "The demo mix" : undefined}
        className={begun ? "size-full" : "size-full **:data-[slot=dj-booth-power]:hidden"}
      />
      {begun ? null : (
        <div
          data-slot="dj-booth-begin"
          className="dark absolute inset-x-group top-1/2 mx-auto flex w-fit -translate-y-1/2 flex-col items-center gap-items rounded-floating border border-floating-border bg-floating p-group text-center text-foreground shadow-floating backdrop-floating"
        >
          <div className="flex flex-wrap justify-center gap-items">
            <Button
              disabled={pressing}
              onClick={() => {
                begin()
                mix.start()
              }}
            >
              <PlayIcon />
              {pressing ? "Pressing records…" : "Play the demo mix"}
            </Button>
            <Button variant="outline" onClick={begin}>
              <HandIcon />
              Play it yourself
            </Button>
          </div>
          <p className="text-caption text-pretty text-muted-foreground">
            Both turn the sound on. The demo mix is a script that calls the actions an agent uses.
          </p>
        </div>
      )}
      {mix.failure ? (
        <output className="absolute inset-x-0 bottom-0 p-items text-center text-caption text-destructive">
          {mix.failure}
        </output>
      ) : null}
    </div>
  )
}
