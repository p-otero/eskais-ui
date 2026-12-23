import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PageHeader } from "@/components/ui/page-header"
import { PasswordInput } from "@/components/ui/password-input"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"

/** A second screen, with one control in a closed tab and one that holds a secret. */
function SettingsScreen() {
  const [saved, setSaved] = useState<string | null>(null)
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-section p-inset-surface">
      <PageHeader title="Shop settings" description="What customers read, and how orders reach the warehouse." />
      <Tabs defaultValue="shop" className="max-w-xl">
        <TabsList aria-label="Settings">
          <TabsTab value="shop">Shop</TabsTab>
          <TabsTab value="warehouse">Warehouse</TabsTab>
        </TabsList>
        <TabsPanel value="shop">
          <div className="flex flex-col gap-group">
            <Field>
              <FieldLabel>Shop name</FieldLabel>
              <Input defaultValue="North & Oak" />
            </Field>
          </div>
        </TabsPanel>
        <TabsPanel value="warehouse">
          <div className="flex flex-col gap-group">
            <Field>
              <FieldLabel>Warehouse email</FieldLabel>
              <Input defaultValue="" />
            </Field>
            <Field>
              <FieldLabel>Access key</FieldLabel>
              <PasswordInput />
            </Field>
            <div className="flex items-center gap-items">
              <Button
                onClick={() => {
                  setSaved("Saved.")
                }}
              >
                Save warehouse
              </Button>
              <output className="text-body-sm text-muted-foreground">{saved}</output>
            </div>
          </div>
        </TabsPanel>
      </Tabs>
    </main>
  )
}

export { SettingsScreen }
