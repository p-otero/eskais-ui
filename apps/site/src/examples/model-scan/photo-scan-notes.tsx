import { Button } from "@/components/ui/button"

import type { Photo } from "./photo"

function ChosenPhoto({ photo, title, onRemove }: { photo: Photo; title: string; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-items rounded-surface border bg-card px-inset-item py-inset-item">
      <img src={photo.url} alt="" className="size-12 shrink-0 rounded-md object-cover" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-medium">{title}</span>
        <span className="text-caption text-muted-foreground">
          {photo.width} × {photo.height}
        </span>
      </span>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Remove: ${title}`}
        data-agent-confirm={`Removes ${title} from the scan`}
        onClick={onRemove}
      >
        Remove
      </Button>
    </div>
  )
}

function BeforeYouStart() {
  return (
    <ul aria-label="Before you start" className="flex flex-col gap-items text-body-sm text-muted-foreground">
      <li>
        <strong className="font-medium text-foreground">Your photo stays on this device.</strong> It is processed in
        this tab, and never uploaded, stored or logged.
      </li>
      <li>
        <strong className="font-medium text-foreground">Starting downloads the scanner.</strong> About 23 MB the first
        time, 19 MB on a phone (34 and 30 MB unpacked), from this site, cdn.jsdelivr.net and storage.googleapis.com.
      </li>
      <li>
        <strong className="font-medium text-foreground">It makes a stylised character:</strong> a cartoon with your
        proportions and colours, not a likeness.
      </li>
    </ul>
  )
}

export { BeforeYouStart, ChosenPhoto }
