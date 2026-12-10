import { useEffect, useSyncExternalStore } from "react"

import { radii } from "@/lib/appearance-state"
import { isOneOf } from "@/lib/narrow"

import { appearance } from "../appearance"

const HeroVariant = { a: "a", b: "b" } as const

type HeroVariant = (typeof HeroVariant)[keyof typeof HeroVariant]

const subscribeToNothing = () => () => {}

function readVariant(): HeroVariant | null {
  const value = new URLSearchParams(window.location.search).get("hero")
  return value === HeroVariant.a || value === HeroVariant.b ? value : null
}

function useHeroVariant() {
  return useSyncExternalStore(subscribeToNothing, readVariant, () => null)
}

function useRadiusParam() {
  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("radius")
    if (isOneOf(radii, value)) appearance.radius.set(value)
  }, [])
}

const readRadius = () => appearance.radius.get().value

function usePageRadius() {
  const radius = useSyncExternalStore(appearance.radius.subscribe, readRadius, () => "default")
  return radius === "default" ? undefined : radius
}

export { HeroVariant, useHeroVariant, usePageRadius, useRadiusParam }
