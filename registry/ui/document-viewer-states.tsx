"use client"

import { CircleAlertIcon, DownloadIcon, FileQuestionIcon, RotateCcwIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import type { DocumentViewerLabels } from "@/components/ui/document-viewer-labels"
import { Skeleton } from "@/components/ui/skeleton"

function DocumentSkeleton({ labels }: { labels: DocumentViewerLabels }) {
  return (
    <div
      data-slot="document-viewer-loading"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a loading placeholder, not the result of a calculation an output holds
      role="status"
      aria-label={labels.loading}
      className="flex min-h-0 flex-1 justify-center bg-muted p-group"
    >
      {/* oxlint-disable-next-line shadcn/no-arbitrary-values -- the shape of an A4 page, 1 by the square root of 2 */}
      <Skeleton className="aspect-[1/1.414] h-fit w-full max-w-2xl rounded-control" />
    </div>
  )
}

function DocumentUnsupported({
  labels,
  name,
  onDownload,
}: {
  labels: DocumentViewerLabels
  name: string
  onDownload: ((event: Event) => void) | undefined
}) {
  return (
    <Empty data-slot="document-viewer-unsupported" size="page" className="bg-muted">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileQuestionIcon />
        </EmptyMedia>
        <EmptyTitle>{labels.unsupported}</EmptyTitle>
        <EmptyDescription>
          {name && <span className="block truncate font-medium text-foreground">{name}</span>}
          {labels.unsupportedDescription}
        </EmptyDescription>
      </EmptyHeader>
      {onDownload && (
        <EmptyContent>
          <Button
            onClick={(event) => {
              onDownload(event.nativeEvent)
            }}
          >
            <DownloadIcon />
            {labels.download}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

function DocumentFailed({ labels, onRetry }: { labels: DocumentViewerLabels; onRetry?: () => void }) {
  return (
    <Empty data-slot="document-viewer-error" role="alert" size="page" className="bg-muted">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="text-destructive">
          <CircleAlertIcon />
        </EmptyMedia>
        <EmptyTitle>{labels.failed}</EmptyTitle>
      </EmptyHeader>
      {onRetry && (
        <EmptyContent>
          <Button variant="outline" onClick={onRetry}>
            <RotateCcwIcon />
            {labels.retry}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

export { DocumentFailed, DocumentSkeleton, DocumentUnsupported }
