"use client"

import { FileFormat, ResourceFormMode } from "@eskais/app-sdk"

import { ResourcePage } from "@/components/ui/resource-page"

import { customerImport } from "./imports"
import { customers, orders } from "./resources"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

export function CustomersList() {
  return (
    <ResourcePage resource={customers} form={ResourceFormMode.page} importer={customerImport} exporter={spreadsheets} />
  )
}

export function OrdersList() {
  return <ResourcePage resource={orders} form={ResourceFormMode.page} exporter={spreadsheets} />
}
