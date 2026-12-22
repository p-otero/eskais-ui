import { usePart } from "@ui-sdk/react/primitive"
import { HandIcon, MousePointer2Icon, Redo2Icon, Trash2Icon, Undo2Icon } from "lucide-react"
import { memo, useMemo } from "react"

import type { NodeCanvasLabels } from "@/components/ui/node-canvas-labels"
import type { CanvasHandle } from "@/components/ui/node-canvas-node"
import { CanvasReason, CanvasTool, type NodeCanvasState } from "@/components/ui/node-canvas-state"
import { Toggle, ToggleGroup } from "@/components/ui/toggle-group"
import { useStateOf } from "@/components/ui/use-node-canvas-view"
import { ZoomPanAction } from "@/components/ui/zoom-pan-controls"
import { isOneOf } from "@/lib/narrow"

type ActionProps = { handle: CanvasHandle; labels: NodeCanvasLabels; readOnly: boolean }

const toolOf = (state: NodeCanvasState) => state.tool
const canUndoOf = (state: NodeCanvasState) => state.history.undo
const canRedoOf = (state: NodeCanvasState) => state.history.redo
const canRemoveOf = (state: NodeCanvasState) => state.selected.length > 0 || state.edge !== null

const ToolToggle = memo(function ToolToggle({ handle, labels }: Omit<ActionProps, "readOnly">) {
  const tool = useStateOf(handle, toolOf)
  const { api } = handle
  return (
    <ToggleGroup
      aria-label={labels.tools}
      value={[tool]}
      onValueChange={(value) => {
        const next = value.at(-1)
        if (isOneOf(Object.values(CanvasTool), next)) api.setTool(next)
      }}
      className="gap-px"
    >
      <Toggle value={CanvasTool.pan} size="icon" aria-label={labels.panTool} className="size-control-sm">
        <HandIcon />
      </Toggle>
      <Toggle value={CanvasTool.select} size="icon" aria-label={labels.selectTool} className="size-control-sm">
        <MousePointer2Icon />
      </Toggle>
    </ToggleGroup>
  )
})

/** The canvas's own buttons in the view's bar: the drag tool, undo, redo and delete. */
function CanvasActions({ handle, labels, readOnly }: ActionProps) {
  const canUndo = useStateOf(handle, canUndoOf)
  const canRedo = useStateOf(handle, canRedoOf)
  const canRemove = useStateOf(handle, canRemoveOf)
  const { api } = handle
  const runs = useMemo(
    () => ({
      undo: (event: Event) => api.undo(event),
      redo: (event: Event) => api.redo(event),
      remove: (event: Event) => api.removeSelection({ reason: CanvasReason.itemPress, event }),
    }),
    [api],
  )
  return (
    <>
      <ToolToggle handle={handle} labels={labels} />
      {!readOnly && (
        <>
          <ZoomPanAction label={labels.undo} icon={Undo2Icon} run={runs.undo} disabled={!canUndo} />
          <ZoomPanAction label={labels.redo} icon={Redo2Icon} run={runs.redo} disabled={!canRedo} />
          <ZoomPanAction
            label={labels.remove}
            icon={Trash2Icon}
            run={runs.remove}
            disabled={!canRemove}
            confirm={labels.removing}
          />
        </>
      )}
    </>
  )
}

/** The whole canvas in miniature, with the view as a frame; a press or a drag on it moves the view there. */
const CanvasMinimap = memo(function CanvasMinimap({ handle }: { handle: CanvasHandle }) {
  return usePart(
    handle,
    "minimap",
    {},
    {
      className:
        "absolute start-floating bottom-floating z-sticky h-28 w-44 cursor-pointer surface-floating p-inline [--minimap-node:var(--input-strong)] [--minimap-selected:var(--primary)] narrow:hidden",
      children: (
        <div className="relative size-full overflow-clip">
          <canvas className="block size-full" />
          <div
            data-minimap-view=""
            className="absolute top-0 left-0 rounded-xs border border-foreground bg-foreground/5"
          />
        </div>
      ),
    },
  )
})

export { CanvasActions, CanvasMinimap }
