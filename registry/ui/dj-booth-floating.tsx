import { createPopoverController, type PopoverController } from "@ui-sdk/react/popover"
import {
  ArrowDownToDotIcon,
  AudioWaveformIcon,
  CircleIcon,
  Disc3Icon,
  DownloadIcon,
  EllipsisIcon,
  HeadphonesIcon,
  KeyboardIcon,
  MaximizeIcon,
  MinimizeIcon,
  ScanEyeIcon,
  SquareIcon,
  UserRoundIcon,
} from "lucide-react"
import { useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { RecorderPhase, type Recording, type RecorderState } from "@/components/ui/dj-booth-recorder"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { StatusDot } from "@/components/ui/status-pill"
import { ToggleGroup, Toggle } from "@/components/ui/toggle-group"
import { useElapsed } from "@/components/ui/use-dj-booth-chrome"
import type { DjBoothCamera } from "@/components/ui/use-dj-booth"
import { cn } from "@/lib/utils"
import { ShotKind } from "@/components/ui/dj-booth-view"

/** The glass every piece of the booth's chrome floats on over the stage. */
const boothGlassClassName = "border border-floating-border bg-floating shadow-floating backdrop-floating"

const barGroupClassName = cn(
  "pointer-events-auto flex shrink-0 items-center gap-px rounded-full p-control-inset",
  boothGlassClassName,
)

const iconClassName = "rounded-full"

/** The words of the bar over the stage: who's mixing, the cameras and the tools. */
type DjBoothChromeLabels = {
  /** The booth's name in the status pill, when the booth has no `title`. */
  title: string
  noOneMixing: string
  /** Who is mixing, by name: "Your agent is mixing". */
  mixing: (who: string) => string
  /** Who mixes, when the booth names no one. */
  agent: string
  camera: string
  cameras: Record<DjBoothCamera, string>
  crate: string
  waves: string
  fullScreen: string
  recordSet: string
  stopRecording: string
  /** The recording's length while it records: "1:05". */
  recordingTime: (seconds: number) => string
  downloadRecording: string
  /** The menu that holds the tools a narrow booth has no room for. */
  more: string
}

const djBoothChromeLabels: DjBoothChromeLabels = {
  title: "DJ booth",
  noOneMixing: "No one is mixing",
  mixing: (who) => `${who} is mixing`,
  agent: "Your agent",
  camera: "Camera",
  cameras: { follow: "Follow the agent", dj: "DJ's view", top: "From above" },
  crate: "Crate",
  waves: "Waves",
  fullScreen: "Full screen",
  recordSet: "Record the set",
  stopRecording: "Stop recording",
  recordingTime: (seconds) => `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`,
  downloadRecording: "Download the recording",
  more: "More",
}

const cameraIcons: Record<DjBoothCamera, ReactNode> = {
  follow: <ScanEyeIcon />,
  dj: <UserRoundIcon />,
  top: <ArrowDownToDotIcon />,
}

const cameraOrder: readonly DjBoothCamera[] = ["follow", ShotKind.dj, ShotKind.top]

function download(recording: Recording) {
  const link = document.createElement("a")
  link.href = recording.url
  link.download = recording.name
  link.click()
}

type BarProps = {
  narrow: boolean
  /** Whether the pointer is a finger, which has no keyboard shortcuts to list. */
  coarse: boolean
  title: ReactNode
  mixer: string | null
  live: boolean
  camera: DjBoothCamera
  onCamera: (camera: DjBoothCamera) => void
  crate: boolean
  onCrate: (open: boolean) => void
  waves: boolean
  onWaves: (shown: boolean) => void
  phones: { name: string; content: ReactNode } | null
  shortcuts: {
    name: string
    render: (controller: PopoverController, trigger: boolean) => ReactNode
  } | null
  recorder: { state: RecorderState; supported: boolean; ready: boolean; start: () => void; stop: () => void } | null
  fullscreen: { full: boolean; enabled: boolean; toggle: () => void }
  /** The app's own buttons, at the end of the bar, like one that connects an agent. */
  actions: ReactNode
  labels: DjBoothChromeLabels
}

function RecordButton({
  recorder,
  labels,
}: {
  recorder: NonNullable<BarProps["recorder"]>
  labels: DjBoothChromeLabels
}) {
  const { state } = recorder
  const since = state.phase === RecorderPhase.recording ? state.since : null
  const seconds = useElapsed(since)
  if (since !== null) {
    const time = labels.recordingTime(seconds)
    return (
      <Button
        variant="ghost"
        aria-label={labels.stopRecording}
        tooltip={labels.stopRecording}
        className="rounded-full font-mono text-caption tabular-nums"
        onClick={recorder.stop}
      >
        <SquareIcon className="fill-destructive text-destructive" />
        {time}
      </Button>
    )
  }
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={labels.recordSet}
      disabled={!recorder.ready}
      focusableWhenDisabled
      className={iconClassName}
      onClick={recorder.start}
    >
      <CircleIcon className="fill-destructive text-destructive" />
    </Button>
  )
}

/**
 * The bar over the stage: a pill with the booth's name and who's mixing, the cameras in the middle, and the tools at
 * the end (crate, phones, shortcuts, waves, recording, full screen) with the app's `actions`. On a narrow booth the
 * tools past the crate move into a More menu.
 */
function DjBoothBar({
  narrow,
  coarse,
  title,
  mixer,
  live,
  camera,
  onCamera,
  crate,
  onCrate,
  waves,
  onWaves,
  phones,
  shortcuts,
  recorder,
  fullscreen,
  actions,
  labels,
}: BarProps) {
  const [phonesPopover] = useState<PopoverController>(() => createPopoverController())
  const [shortcutsPopover] = useState<PopoverController>(() => createPopoverController())
  const more = useRef<HTMLButtonElement>(null)
  const recording = recorder?.state.recording ?? null
  const isRecording = recorder?.state.phase === RecorderPhase.recording

  const phonesPart = phones ? (
    <Popover controller={phonesPopover}>
      {narrow ? null : (
        <PopoverTrigger variant="ghost" size="icon" aria-label={phones.name} className={iconClassName}>
          <HeadphonesIcon />
        </PopoverTrigger>
      )}
      <PopoverContent className="dark w-80">
        <PopoverTitle>{phones.name}</PopoverTitle>
        {phones.content}
      </PopoverContent>
    </Popover>
  ) : null
  const shortcutsPart = shortcuts && !coarse ? shortcuts.render(shortcutsPopover, !narrow) : null

  return (
    <div data-slot="dj-booth-bar" className="grid items-center gap-items">
      <div className="@container min-w-0">
        <div
          data-slot="dj-booth-status"
          className={cn(
            "pointer-events-auto flex h-control w-fit max-w-full items-center gap-items rounded-full px-control-x text-body-sm",
            boothGlassClassName,
          )}
        >
          <span className={cn("truncate font-semibold", narrow && "@max-[7rem]:sr-only")}>{title}</span>
          <span
            aria-hidden="true"
            className={cn("h-4 w-px shrink-0 bg-floating-border", narrow && "@max-[7rem]:hidden")}
          />
          <StatusDot
            tone={live ? "success" : "neutral"}
            pulse={live}
            label={live ? labels.mixing(mixer ?? labels.agent) : labels.noOneMixing}
          />
          <span aria-hidden="true" className={cn("truncate text-muted-foreground", narrow && "sr-only")}>
            {live ? labels.mixing(mixer ?? labels.agent) : labels.noOneMixing}
          </span>
        </div>
      </div>
      <ToggleGroup<DjBoothCamera>
        aria-label={labels.camera}
        value={[camera]}
        deselectable={false}
        onValueChange={(value) => {
          const [next] = value
          if (next) onCamera(next)
        }}
        className={cn(barGroupClassName, "gap-px")}
      >
        {cameraOrder.map((each) => (
          <Toggle key={each} value={each} size="icon" aria-label={labels.cameras[each]} className={iconClassName}>
            {cameraIcons[each]}
          </Toggle>
        ))}
      </ToggleGroup>
      <div className="flex min-w-0 items-center gap-items justify-self-end">
        <div className={barGroupClassName}>
          <Toggle
            size="icon"
            aria-label={labels.crate}
            pressed={crate}
            onPressedChange={onCrate}
            className={iconClassName}
          >
            <Disc3Icon />
          </Toggle>
          {narrow ? null : (
            <>
              {phonesPart}
              {shortcutsPart}
              <Toggle
                size="icon"
                aria-label={labels.waves}
                pressed={waves}
                onPressedChange={onWaves}
                className={iconClassName}
              >
                <AudioWaveformIcon />
              </Toggle>
              {recorder?.supported ? <RecordButton recorder={recorder} labels={labels} /> : null}
              {recording && !isRecording ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={labels.downloadRecording}
                  className={iconClassName}
                  onClick={() => {
                    download(recording)
                  }}
                >
                  <DownloadIcon />
                </Button>
              ) : null}
              {fullscreen.enabled ? (
                <Toggle
                  size="icon"
                  aria-label={labels.fullScreen}
                  pressed={fullscreen.full}
                  onPressedChange={fullscreen.toggle}
                  className={iconClassName}
                >
                  {fullscreen.full ? <MinimizeIcon /> : <MaximizeIcon />}
                </Toggle>
              ) : null}
            </>
          )}
          {narrow ? (
            <>
              {phonesPart}
              {shortcutsPart}
              {isRecording ? <RecordButton recorder={recorder} labels={labels} /> : null}
              <DropdownMenu>
                <DropdownMenuTrigger
                  ref={more}
                  variant="ghost"
                  size="icon"
                  aria-label={labels.more}
                  className={iconClassName}
                >
                  <EllipsisIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="dark" align="end">
                  {phones ? (
                    <DropdownMenuItem
                      onSelect={() => {
                        void phonesPopover.open({ anchor: more.current ?? undefined })
                      }}
                    >
                      <HeadphonesIcon />
                      {phones.name}
                    </DropdownMenuItem>
                  ) : null}
                  {shortcutsPart ? (
                    <DropdownMenuItem
                      onSelect={() => {
                        void shortcutsPopover.open({ anchor: more.current ?? undefined })
                      }}
                    >
                      <KeyboardIcon />
                      {shortcuts?.name}
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuCheckboxItem value="waves" checked={waves} onCheckedChange={onWaves}>
                    <DropdownMenuItemIndicator />
                    {labels.waves}
                  </DropdownMenuCheckboxItem>
                  {recorder?.supported ? (
                    <DropdownMenuItem
                      disabled={!isRecording && !recorder.ready}
                      onSelect={isRecording ? recorder.stop : recorder.start}
                    >
                      {isRecording ? <SquareIcon /> : <CircleIcon />}
                      {isRecording ? labels.stopRecording : labels.recordSet}
                    </DropdownMenuItem>
                  ) : null}
                  {recording && !isRecording ? (
                    <DropdownMenuItem
                      onSelect={() => {
                        download(recording)
                      }}
                    >
                      <DownloadIcon />
                      {labels.downloadRecording}
                    </DropdownMenuItem>
                  ) : null}
                  {fullscreen.enabled ? (
                    <DropdownMenuCheckboxItem
                      value="full"
                      checked={fullscreen.full}
                      onCheckedChange={fullscreen.toggle}
                    >
                      <DropdownMenuItemIndicator />
                      {labels.fullScreen}
                    </DropdownMenuCheckboxItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : null}
        </div>
        {actions ? <div className={cn(barGroupClassName, "[&>button]:rounded-full")}>{actions}</div> : null}
      </div>
    </div>
  )
}

export { boothGlassClassName, DjBoothBar, djBoothChromeLabels }
export type { DjBoothChromeLabels }
