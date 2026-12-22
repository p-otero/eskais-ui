"use client"

import { FileFormat } from "@eskais/app-sdk/files"
import { ResourceFormMode } from "@eskais/app-sdk"

import { ResourcePage } from "@/components/ui/resource-page"

import { customerImport, productImport } from "./imports"
import { productsUrl } from "./product-query"
import {
  blockCustomer,
  customers,
  exportSelectedOrders,
  issueInvoice,
  orderAssignee,
  orders,
  orderWorkflow,
  products,
  simulateConcurrentEdit,
} from "./resources"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

const orderSteps = [...orderWorkflow.all(), orderAssignee.assignToMe]
const productActions = process.env.NODE_ENV === "production" ? [] : [simulateConcurrentEdit]

export function CustomersList() {
  return (
    <ResourcePage
      resource={customers}
      form={ResourceFormMode.page}
      rowActions={[blockCustomer, issueInvoice]}
      bulkActions={[blockCustomer]}
      importer={customerImport}
      exporter={spreadsheets}
      columnMenu
      savedViews
    />
  )
}

export function OrdersList() {
  return (
    <ResourcePage
      resource={orders}
      form={ResourceFormMode.page}
      rowActions={orderSteps}
      bulkActions={[orderWorkflow.actions.approve, orderAssignee.assignToMe, exportSelectedOrders]}
      exporter={spreadsheets}
      columnMenu
      savedViews
    />
  )
}

export function ProductsList() {
  return (
    <ResourcePage
      resource={products}
      view={{ codec: productsUrl }}
      rowActions={productActions}
      importer={productImport}
      exporter={spreadsheets}
      columnMenu
      savedViews
    />
  )
}
