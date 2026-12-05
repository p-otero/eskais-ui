"use client"

import { NavScreen } from "@/components/ui/nav-screen"

import { CustomersList, OrdersList, ProductsList } from "./list-screens"
import { nav } from "./nav"

export function AdminScreen() {
  return (
    <NavScreen nav={nav} lists={{ customers: <CustomersList />, orders: <OrdersList />, products: <ProductsList /> }} />
  )
}
