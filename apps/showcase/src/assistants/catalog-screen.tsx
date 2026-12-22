import { FormLayout, ResourceAction, ResourceFormMode } from "@eskais/app-sdk"
import { DataLayer, useResource, useResourceCount } from "@eskais/app-sdk/react"
import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { createDataClient } from "@/components/ui/server-data"
import { ServerDataTableFilterUi } from "@/components/ui/server-data-table"
import { ToastStack } from "@/components/ui/toast"

import { locale, notifyCustomers, offers, products } from "./catalog-resources"

const client = createDataClient()
const rowActions = [ResourceAction.remove]

function NewOffer() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true)
        }}
      >
        <PlusIcon />
        New offer
      </Button>
      <ResourceForm
        resource={offers}
        mode={ResourceFormMode.dialog}
        draft={false}
        open={open}
        onOpenChange={setOpen}
        onSaved={() => {
          setOpen(false)
        }}
      />
    </>
  )
}

function ProductRecord({ id }: { id: number }) {
  const { row } = useResource(products, id)
  return (
    <section aria-label="Product record">
      <Card>
        <CardHeader>
          <CardTitle>{row?.name ?? "Product"}</CardTitle>
          <CardDescription>Changes are saved when you press Save changes.</CardDescription>
        </CardHeader>
        <CardContent>
          <ResourceForm key={id} resource={products} id={id} layout={FormLayout.grid} draft={false} />
        </CardContent>
      </Card>
    </section>
  )
}

function Catalog() {
  const [selected, setSelected] = useState(1)
  const activeOffers = useResourceCount(offers, {}, {}).count
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-section p-inset-surface">
      <PageHeader
        title="Catalog"
        description={`Prices, stock and offers of the shop. ${activeOffers === 1 ? "1 active offer" : `${String(activeOffers ?? 0)} active offers`}.`}
        actions={
          <div className="flex flex-wrap items-center gap-items">
            <NewOffer />
            <ResourceActionButton action={notifyCustomers} variant="outline" />
          </div>
        }
      />
      <ResourceTable
        resource={products}
        pageSize={8}
        rowActions={rowActions}
        filterUi={ServerDataTableFilterUi.search}
        onRowOpen={(row) => {
          setSelected(row.id)
        }}
      />
      <ProductRecord id={selected} />
    </div>
  )
}

function CatalogScreen() {
  return (
    <DataLayer client={client} locale={locale}>
      <Catalog />
      <ToastStack labels={{ close: locale.t("catalog.close") }} />
    </DataLayer>
  )
}

export { CatalogScreen }
