import { Progress, ProgressLabel, ProgressTrack, ProgressValue } from "@/components/ui/progress"
import { boothGlassClassName } from "@/components/ui/dj-booth-floating"
import { VoiceModelPhase, type VoiceModelState } from "@/components/ui/dj-booth-reader"
import { useRecent } from "@/components/ui/use-dj-booth-chrome"
import { cn } from "@/lib/utils"

/** The loading card's words: what it reads and what it fetches. */
type DjBoothLoadingLabels = {
  readingMaps: string
  /** How many records are read: "1 of 2". */
  ofRecords: (done: number, total: number) => string
  voiceModel: string
  /** How much of the voice model has come: "3.2 / 12.1 MB". */
  megabytes: (loaded: number, total: number) => string
  /** The voice model couldn't load: the booth mixes on without it. */
  voiceUnavailable: string
}

const djBoothLoadingLabels: DjBoothLoadingLabels = {
  readingMaps: "Reading maps",
  ofRecords: (done, total) => `${String(done)} of ${String(total)}`,
  voiceModel: "Voice model",
  megabytes: (loaded, total) => `${(loaded / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB`,
  voiceUnavailable: "Not available",
}

const failureShownMs = 5000

const rowClassName = "flex w-full flex-wrap items-baseline justify-between gap-inline"
const labelClassName = "text-caption font-normal text-foreground"
const valueClassName = "font-mono text-caption text-muted-foreground"
const trackClassName = "h-1"

type LoadingProps = {
  /** Records read (their maps and, while listening for voices, their voices) out of all of them. */
  maps: { done: number; total: number }
  model: VoiceModelState
  labels: DjBoothLoadingLabels
}

/**
 * A small card under the booth's status pill while it reads its records and fetches the voice model in the
 * background, with a bar for each; it goes once both are done. A model that fails shows that briefly and quietly.
 */
function DjBoothLoading({ maps, model, labels }: LoadingProps) {
  const failed = useRecent(model.phase === VoiceModelPhase.failed ? 1 : 0, failureShownMs)
  const reading = maps.done < maps.total
  const loading = model.phase === VoiceModelPhase.loading
  if (!reading && !loading && !failed) return null
  return (
    <div
      data-slot="dj-booth-loading"
      className={cn(
        "pointer-events-auto flex w-72 max-w-full flex-col gap-items self-start rounded-floating px-inset-item py-inset-item",
        boothGlassClassName,
      )}
    >
      {reading ? (
        <Progress value={maps.done} max={maps.total} className={rowClassName}>
          <ProgressLabel className={labelClassName}>{labels.readingMaps}</ProgressLabel>
          <ProgressValue className={valueClassName}>{labels.ofRecords(maps.done, maps.total)}</ProgressValue>
          <ProgressTrack className={trackClassName} />
        </Progress>
      ) : null}
      {loading ? (
        <Progress value={model.loaded} max={model.total} className={rowClassName}>
          <ProgressLabel className={labelClassName}>{labels.voiceModel}</ProgressLabel>
          <ProgressValue className={valueClassName}>{labels.megabytes(model.loaded, model.total)}</ProgressValue>
          <ProgressTrack className={trackClassName} />
        </Progress>
      ) : failed ? (
        <p data-slot="dj-booth-voice-failed" className={rowClassName}>
          <span className={labelClassName}>{labels.voiceModel}</span>
          <span className="text-caption text-muted-foreground">{labels.voiceUnavailable}</span>
        </p>
      ) : null}
    </div>
  )
}

export { DjBoothLoading, djBoothLoadingLabels }
export type { DjBoothLoadingLabels }
