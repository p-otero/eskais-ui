import { cn } from "@/lib/utils"

/** The recorder's own lamp: off, or lit while it listens. */
function RecorderLamp({ lit = false }: { lit?: boolean }) {
  return (
    <span
      aria-hidden
      data-slot="recorder-lamp"
      data-lit={lit ? "" : undefined}
      className={cn(
        "relative inline-flex size-control-sm shrink-0 items-center justify-center rounded-full border transition-colors duration-panel ease-standard",
        lit ? "border-destructive-border bg-destructive-soft" : "border-border bg-muted",
      )}
    >
      {lit ? (
        <span className="absolute size-3 rounded-full bg-destructive opacity-60 motion-safe:animate-ping" />
      ) : null}
      <span
        className={cn("size-3 rounded-full transition-colors", lit ? "bg-destructive" : "bg-muted-foreground/50")}
      />
    </span>
  )
}

export { RecorderLamp }
