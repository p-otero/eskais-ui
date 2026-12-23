import { BotIcon, PlayIcon } from "lucide-react"
import { useMemo } from "react"

import { CodeBlock } from "@/components/ui/code-block"
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { DjBooth } from "@/components/ui/dj-booth"
import { createDjBoothController } from "@/components/ui/dj-booth-primitive"
import { cssVars } from "@/lib/utils"

import { agent } from "../agent"
import { paintEskais } from "./dj-booth-marks"
import { djBoothPrompt } from "./dj-booth-prompt"
import { boothLabel, useBoothMix } from "./use-booth-mix"
import "../../../../registry/styles/dj-booth.css"

// Spec: agents that run JavaScript on the page (a browser extension, Playwright) reach the bridge here; browsers with
// WebMCP site tools get it through registerTools.
Object.assign(window, { agent })

function ConnectAgent({ mix, onDemo }: { mix: ReturnType<typeof useBoothMix>; onDemo: () => void }) {
  const pressing = mix.crate.length === 0
  return (
    <Dialog>
      <DialogTrigger variant="default" size="icon" aria-label="Connect your agent">
        <BotIcon />
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Connect your agent</DialogTitle>
          <DialogDescription>
            Give this prompt to an agent that can reach the page, turn the sound on, and watch it mix. It plays the
            booth live through the same actions a person&apos;s controls reach.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <CodeBlock
            code={djBoothPrompt(
              boothLabel,
              mix.crate.map((track) => track.title),
            )}
            language="md"
            title="Prompt"
            copyable
            wrap
            maxHeight="24rem"
          />
          {mix.failure ? <p className="text-body-sm text-destructive">{mix.failure}</p> : null}
        </DialogBody>
        <DialogFooter className="items-center sm:justify-between">
          <p className="text-body-sm text-muted-foreground">
            Or listen to the demo mix: a scripted set played through those actions.
          </p>
          <DialogClose variant="outline" disabled={pressing || mix.mixing} onClick={onDemo}>
            <PlayIcon />
            {pressing ? "Pressing records…" : mix.mixing ? "Playing the demo mix" : "Play the demo mix"}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DjBoothDemo() {
  const controller = useMemo(() => createDjBoothController(), [])
  const mix = useBoothMix(agent)
  return (
    <main className="h-dvh bg-background" style={cssVars({ "--dj-booth-radius": 0 })}>
      <DjBooth
        aria-label={boothLabel}
        crate={mix.crate}
        controller={controller}
        room="tiles"
        roomMarks={paintEskais}
        mixer={mix.mixing ? "The demo mix" : undefined}
        className="h-full"
        actions={
          <ConnectAgent
            mix={mix}
            onDemo={() => {
              controller.power()
              mix.start()
            }}
          />
        }
      />
    </main>
  )
}

export { DjBoothDemo }
