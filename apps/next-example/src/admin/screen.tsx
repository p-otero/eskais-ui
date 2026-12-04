"use client"

import { NavScreen } from "@/components/ui/nav-screen"

import { CustomersList, OrdersList } from "./list-screens"
import { nav } from "./nav"

/** The client side of the catch-all page: the screen of the current path, with the lists that import and export. */
export function AdminScreen() {
  return <NavScreen nav={nav} lists={{ customers: <CustomersList />, orders: <OrdersList /> }} />
}
