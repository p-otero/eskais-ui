"use client"

import { NavScreen } from "@/components/ui/nav-screen"

import { nav } from "./nav"

/** The client side of the catch-all page: the screen of the current path. */
export function AdminScreen() {
  return <NavScreen nav={nav} />
}
