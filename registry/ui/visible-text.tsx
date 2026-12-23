import type { ClipboardEvent, ComponentProps } from "react"

import { directionRuns, TextSegmentKind, visibleSegments } from "@/lib/invisible-characters"

type VisibleTextProps = Omit<ComponentProps<"bdi">, "children"> & {
  /** Untrusted text: shown character for character, with every character that wouldn't show drawn as its code. */
  text: string
}

const HIDDEN = "[data-slot=visible-text-hidden]"

function Runs({ text }: { text: string }) {
  const runs = directionRuns(text)
  if (runs.length === 1 && !runs[0]!.rtl) return text
  return runs.map((run, index) =>
    run.rtl ? (
      // oxlint-disable-next-line react/no-array-index-key -- runs of one string have no identity but their order
      <bdi key={index} dir="rtl">
        {run.text}
      </bdi>
    ) : (
      run.text
    ),
  )
}

/**
 * Text that can't hide anything: a bidi override, a zero-width or control character, a no-break or other look-alike
 * space shows as a marked `U+202E`, read out the same way. Right-to-left words keep their place in the logical order,
 * so a right-to-left run can't move the text around it. Copying a selection copies the characters themselves.
 */
function VisibleText({ text, className, onCopy, ...props }: VisibleTextProps) {
  const segments = visibleSegments(text)
  return (
    <bdi
      data-slot="visible-text"
      dir="ltr"
      className={className}
      onCopy={(event) => {
        onCopy?.(event)
        copyExactText(event)
      }}
      {...props}
    >
      {segments.map((segment, index) =>
        segment.kind === TextSegmentKind.text ? (
          // oxlint-disable-next-line react/no-array-index-key -- segments of one string have no identity but their order
          <Runs key={index} text={segment.text} />
        ) : (
          <span
            // oxlint-disable-next-line react/no-array-index-key -- segments of one string have no identity but their order
            key={index}
            data-slot="visible-text-hidden"
            data-code-point={segment.codePoint}
            className="mx-px inline-block rounded-sm border border-warning-border bg-warning-soft px-px align-baseline font-mono text-caption leading-none text-warning-soft-foreground"
          >
            {segment.codePoint}
          </span>
        ),
      )}
    </bdi>
  )
}

function characterOf(codePoint: string) {
  return String.fromCodePoint(Number.parseInt(codePoint.slice(2), 16))
}

/** A copy handler that puts back the characters a `VisibleText` drew as codes. */
function copyExactText(event: ClipboardEvent<HTMLElement>) {
  const selection = event.currentTarget.ownerDocument.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const fragment = range.cloneContents()
  if (!fragment.querySelector(HIDDEN)) return
  for (const marker of fragment.querySelectorAll<HTMLElement>(HIDDEN)) {
    marker.replaceWith(characterOf(marker.dataset.codePoint ?? ""))
  }
  event.clipboardData.setData("text/plain", fragment.textContent)
  event.preventDefault()
}

export { copyExactText, VisibleText }
export type { VisibleTextProps }
