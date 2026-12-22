"use client"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import type { LazyModule } from "@/components/ui/use-lazy-module"
import { Tone } from "@/lib/tone"
import { useState } from "react"

type LazyRetryProps = {
  /** What didn't load: the button asks again for those that aren't here. */
  modules: readonly LazyModule<unknown>[]
  labels: { failed: string; retry: string }
  className?: string
}

/** In place of what a module draws when it couldn't load (offline, a new deploy): why, and a button to try again. */
function LazyRetry({ modules, labels, className }: LazyRetryProps) {
  const [pending, setPending] = useState(false)
  const retry = () => {
    setPending(true)
    void Promise.allSettled(modules.map((module) => module.load())).then(() => {
      setPending(false)
    })
  }
  return (
    <Alert tone={Tone.destructive} live className={className}>
      <AlertDescription className="flex flex-wrap items-center gap-items">
        {labels.failed}
        <Button type="button" variant="outline" size="sm" loading={pending} onClick={retry}>
          {labels.retry}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

export { LazyRetry }
export type { LazyRetryProps }
