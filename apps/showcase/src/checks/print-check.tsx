import { CommandIcon, FolderIcon, InboxIcon, SunIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DataTable, type DataTableColumn } from "@/components/ui/data-table"
import { DescriptionDetails, DescriptionItem, DescriptionList, DescriptionTerm } from "@/components/ui/description-list"
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Floating, FloatingContent } from "@/components/ui/floating"
import { Link } from "@/components/ui/link"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { Shell, type ShellRoute } from "@/components/ui/shell"
import { SidebarBrand } from "@/components/ui/sidebar"
import { Stat, StatGroup, StatLabel, StatValue } from "@/components/ui/stat"
import { StatusPill } from "@/components/ui/status-pill"
import { toast, ToastStack } from "@/components/ui/toast"

const routes: ShellRoute[] = [
  { id: "inbox", label: "Inbox", href: "#/inbox", icon: InboxIcon, mobile: true },
  { id: "today", label: "Today", href: "#/today", icon: SunIcon, mobile: true },
  { id: "projects", label: "Projects", href: "#/projects", icon: FolderIcon, mobile: true },
]

type Invoice = { id: string; customer: string; amount: string; status: "Paid" | "Due" }

const invoices: Invoice[] = Array.from({ length: 48 }, (_, index) => ({
  id: `INV-${String(1000 + index)}`,
  customer: ["Northwind", "Globex", "Initech", "Umbrella"][index % 4] ?? "Northwind",
  amount: `${String(120 + index * 7)}.00 EUR`,
  status: index % 3 === 0 ? "Due" : "Paid",
}))

const columns: DataTableColumn<Invoice>[] = [
  { id: "id", header: "Invoice", cell: (row) => row.id, cellClassName: "font-mono" },
  { id: "customer", header: "Customer", cell: (row) => row.customer },
  { id: "amount", header: "Amount", cell: (row) => row.amount },
  {
    id: "status",
    header: "Status",
    cell: (row) => <StatusPill tone={row.status === "Paid" ? "success" : "warning"}>{row.status}</StatusPill>,
  },
]

const events = Array.from({ length: 30 }, (_, index) => `Event ${String(index + 1)}: the invoice was reviewed`)

function PrintCheck() {
  return (
    <>
      <Shell
        routes={routes}
        currentHref="#/inbox"
        main="fill"
        brand={<SidebarBrand icon={<CommandIcon />} title="Acme" label="Acme" />}
      >
        <PageLayout
          width="dense"
          header={
            <PageHeader
              eyebrow="Billing"
              title="Invoices"
              description="Every invoice of the quarter, with its customer and status."
            />
          }
        >
          <div data-print-hidden="" data-testid="print-hidden" className="rounded-surface border p-inset-surface">
            Only on screen: filters and bulk actions.
          </div>
          <StatGroup aria-label="Quarter">
            <Stat>
              <StatLabel>Invoiced</StatLabel>
              <StatValue locale="en-US" value={48} />
            </Stat>
            <Stat>
              <StatLabel>Due</StatLabel>
              <StatValue locale="en-US" value={16} />
            </Stat>
          </StatGroup>
          <Card data-testid="detail">
            <CardHeader>
              <CardTitle headingLevel={2}>INV-1000</CardTitle>
              <CardDescription>
                Sent to Northwind. <Link href="https://example.com/invoices/1000">Open the customer portal</Link>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DescriptionList columns={2} aria-label="Invoice details">
                <DescriptionItem>
                  <DescriptionTerm>Status</DescriptionTerm>
                  <DescriptionDetails>
                    <StatusPill tone="warning">Due</StatusPill>
                  </DescriptionDetails>
                </DescriptionItem>
                <DescriptionItem>
                  <DescriptionTerm>Amount</DescriptionTerm>
                  <DescriptionDetails>120.00 EUR</DescriptionDetails>
                </DescriptionItem>
              </DescriptionList>
            </CardContent>
          </Card>
          <div className="rounded-surface border">
            <ScrollArea className="h-40" data-testid="events">
              <ScrollAreaViewport aria-label="Events" tabIndex={0}>
                <ul className="flex flex-col gap-items p-inset-surface">
                  {events.map((event) => (
                    <li key={event}>{event}</li>
                  ))}
                </ul>
              </ScrollAreaViewport>
              <ScrollAreaScrollbar />
            </ScrollArea>
          </div>
          <div data-testid="table">
            <DataTable
              label="Invoices"
              rows={invoices}
              columns={columns}
              getRowId={(row) => row.id}
              getRowLabel={(row) => row.id}
            />
          </div>
          <div className="flex gap-items">
            <Button variant="outline" onClick={() => toast("Invoice sent")}>
              Send invoice
            </Button>
            <Dialog>
              <DialogTrigger>Open invoice</DialogTrigger>
              <DialogBackdrop />
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Invoice INV-1000</DialogTitle>
                </DialogHeader>
                <DialogBody>
                  <ul data-testid="dialog-lines" className="flex flex-col gap-items">
                    {events.map((event) => (
                      <li key={event}>{event}</li>
                    ))}
                  </ul>
                </DialogBody>
                <DialogFooter>
                  <DialogClose>Close</DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
          <Floating side="bottom" align="center">
            <FloatingContent>
              <Button size="sm">Export</Button>
            </FloatingContent>
          </Floating>
        </PageLayout>
      </Shell>
      <ToastStack />
    </>
  )
}

export { PrintCheck }
