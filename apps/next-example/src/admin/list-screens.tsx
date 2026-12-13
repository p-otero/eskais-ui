"use client"

import { FileFormat, ResourceFormMode } from "@eskais/app-sdk"

import { ResourcePage } from "@/components/ui/resource-page"

import { customerImport, productImport } from "./imports"
import { productsUrl } from "./product-query"
import { customers, orders, products } from "./resources"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

export function CustomersList() {
  return (
    <ResourcePage resource={customers} form={ResourceFormMode.page} importer={customerImport} exporter={spreadsheets} />
  )
}

export function OrdersList() {
  return <ResourcePage resource={orders} form={ResourceFormMode.page} exporter={spreadsheets} />
}

export function ProductsList() {
  return (
    <ResourcePage resource={products} view={{ codec: productsUrl }} importer={productImport} exporter={spreadsheets} />
  )
}
