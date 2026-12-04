"use client"

import { FileFormat, ResourceFormMode } from "@eskais/app-sdk"

import { ResourcePage } from "@/components/ui/resource-page"

import { customerImport } from "./imports"
import { customers, orders } from "./resources"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

/** The customers' list, with an import from CSV or Excel and an export to either. */
export function CustomersList() {
  return (
    <ResourcePage resource={customers} form={ResourceFormMode.page} importer={customerImport} exporter={spreadsheets} />
  )
}

/** The orders' list, exported to CSV or an Excel workbook with the table's columns. */
export function OrdersList() {
  return <ResourcePage resource={orders} form={ResourceFormMode.page} exporter={spreadsheets} />
}
