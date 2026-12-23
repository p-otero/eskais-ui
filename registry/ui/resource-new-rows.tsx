"use client"

import { Button } from "@/components/ui/button"

/** The "N new rows" button of a table whose new rows wait for a press; nothing while there are none. */
function ResourceNewRows({ count, label, onShow }: { count: number; label: string; onShow: () => void }) {
  return (
    <div data-slot="resource-new-rows" aria-live="polite" className="flex justify-center empty:hidden">
      {count > 0 ? (
        <Button variant="secondary" size="sm" onClick={onShow}>
          {label}
        </Button>
      ) : null}
    </div>
  )
}

export { ResourceNewRows }
