"use client"

import { useEffect, useLayoutEffect } from "react"

type Attachable<Target> = { attach(options: { target: Target }): () => void }

/** Keeps `target` set to the look in effect while the caller is mounted. */
function useAppearanceTarget<Target>(appearance: Attachable<Target>, target: Target) {
  useLayoutEffect(() => appearance.attach({ target }), [appearance, target])
}

type Previewing<Scope> = { preview(scope: Scope, values: undefined): void }

/** Drops a level's unsaved preview when the form that made it goes away. */
function useDroppedPreview<Scope>(appearance: Previewing<Scope>, scope: Scope) {
  useEffect(
    () => () => {
      appearance.preview(scope, undefined)
    },
    [appearance, scope],
  )
}

export { useAppearanceTarget, useDroppedPreview }
