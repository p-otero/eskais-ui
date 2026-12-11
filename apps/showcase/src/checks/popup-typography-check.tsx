import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

function PopupTypographyCheck() {
  return (
    <main className="flex flex-col gap-section p-section">
      <p data-slot="body-reference" className="font-sans text-body">
        Body text
      </p>
      <div className="w-96 whitespace-nowrap font-mono text-caption uppercase tracking-meta text-end">
        <ConfirmDialog
          trigger="Delete order"
          title="Delete SO-1042?"
          description="The order and its lines go away for good."
          confirmLabel="Delete"
          tone="destructive"
          agentConfirm="Deletes order SO-1042"
          onConfirm={() => undefined}
        />
        <DropdownMenu>
          <DropdownMenuTrigger>Order actions</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Duplicate order</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </main>
  )
}

export { PopupTypographyCheck }
