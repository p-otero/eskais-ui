import { FileInputTrigger } from "@ui-sdk/react/file-input"
import { FolderOpenIcon, MusicIcon, UploadIcon } from "lucide-react"

import { Button, buttonVariants } from "@/components/ui/button"
import { FolderPhase, type BoothFolder } from "@/components/ui/use-dj-booth-folder"
import { MusicPhase, type MusicFailure, type MusicStatus } from "@/components/ui/use-dj-booth-music"
import { cn } from "@/lib/utils"
import { FetchFailure } from "@/components/ui/dj-booth-library"
import { ReadFailure } from "@/components/ui/dj-booth-reader"

/** What the booth says about adding a person's own music, and how it went. */
type DjBoothMusicLabels = {
  addMusic: string
  /** How to add music from this device, beside the button. */
  musicHint: string
  /** Over the booth while audio files are dragged over it. */
  dropMusic: string
  /** Over the booth while a dragged file isn't audio. */
  dropOnlyAudio: string
  reading: (count: number) => string
  added: (titles: readonly string[]) => string
  failed: (name: string, failure: MusicFailure) => string
  /** Opens a music folder, where the browser can (Chrome, Edge). */
  openFolder: string
  /** How a music folder works, beside its button. */
  folderHint: string
  /** Asks again to read the folder opened on an earlier visit. */
  reopenFolder: (name: string) => string
  listingFolder: (name: string) => string
  /** The folder that's open and how many records it has. */
  folderRecords: (name: string, count: number) => string
  folderFailed: (name: string) => string
}

const djBoothMusicLabels: DjBoothMusicLabels = {
  addMusic: "Add your music",
  musicHint:
    "Drop audio files or a whole folder on the booth, or choose them. They're read on this device and never uploaded, and each one's tempo is found for you.",
  dropMusic: "Drop to add to the crate",
  dropOnlyAudio: "Only audio files",
  reading: (count) => (count === 1 ? "Reading 1 track…" : `Reading ${String(count)} tracks…`),
  added: (titles) => (titles.length > 0 ? `Added ${titles.join(", ")} to the crate.` : ""),
  failed: (name, failure) =>
    failure === ReadFailure.noBeat
      ? `No steady beat found in ${name}.`
      : failure === ReadFailure.unreadable || failure === FetchFailure.notAudio
        ? `${name} isn't audio this browser can play.`
        : failure === FetchFailure.tooLarge
          ? `${name} is too large to add.`
          : failure === FetchFailure.timeout
            ? `${name} took too long to arrive.`
            : `${name} couldn't be fetched.`,
  openFolder: "Open a music folder",
  folderHint:
    "Open a music folder to list your library in the crate. Each record is read on this device only when it's loaded, and nothing is uploaded.",
  reopenFolder: (name) => `Open ${name} again`,
  listingFolder: (name) => `Listing ${name}…`,
  folderRecords: (name, count) => (count === 1 ? `${name}: 1 record` : `${name}: ${String(count)} records`),
  folderFailed: (name) => `${name} couldn't be read.`,
}

function statusText(status: MusicStatus, labels: DjBoothMusicLabels) {
  if (status.phase === MusicPhase.idle) return ""
  if (status.phase === MusicPhase.reading) return labels.reading(status.count)
  return [labels.added(status.added), ...status.failed.map(({ name, failure }) => labels.failed(name, failure))]
    .filter(Boolean)
    .join(" ")
}

function folderText(folder: BoothFolder, labels: DjBoothMusicLabels) {
  const name = folder.name ?? ""
  if (folder.phase === FolderPhase.listing) return labels.listingFolder(name)
  if (folder.phase === FolderPhase.ready) return labels.folderRecords(name, folder.files.length)
  if (folder.phase === FolderPhase.failed) return labels.folderFailed(name)
  return ""
}

/**
 * Where a person adds their own music, at the foot of the crate: the button that opens the file picker, how a drop on
 * the booth works, a music folder where the browser can open one, and how the last files went.
 */
function DjBoothMusic({
  status,
  folder,
  labels,
}: {
  status: MusicStatus
  folder: BoothFolder
  labels: DjBoothMusicLabels
}) {
  const folderLine = folderText(folder, labels)
  return (
    <div
      data-slot="dj-booth-music"
      className="flex flex-col gap-items rounded-control border border-dashed border-input-strong px-inset-item py-inset-item text-body-sm"
    >
      <div className="flex items-start gap-items">
        <UploadIcon className="mt-px size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-muted-foreground">{labels.musicHint}</p>
      </div>
      <FileInputTrigger className={buttonVariants({ variant: "outline", size: "sm", className: "self-start" })}>
        <MusicIcon />
        {labels.addMusic}
      </FileInputTrigger>
      {folder.supported ? (
        <div data-slot="dj-booth-folder" className="flex flex-col gap-items border-t border-border pt-items">
          <p className="text-muted-foreground">{labels.folderHint}</p>
          <div className="flex flex-wrap items-center gap-items">
            {folder.phase === FolderPhase.ask && folder.name ? (
              <Button variant="outline" size="sm" onClick={folder.reopen}>
                <FolderOpenIcon />
                {labels.reopenFolder(folder.name)}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" disabled={folder.phase === FolderPhase.listing} onClick={folder.open}>
              <FolderOpenIcon />
              {labels.openFolder}
            </Button>
          </div>
          <output className={cn(folderLine === "" && "sr-only")}>{folderLine}</output>
        </div>
      ) : null}
      <output className={cn(status.phase === MusicPhase.idle && "sr-only")}>{statusText(status, labels)}</output>
    </div>
  )
}

export { DjBoothMusic, djBoothMusicLabels, statusText }
export type { DjBoothMusicLabels }
