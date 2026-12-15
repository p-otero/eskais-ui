"use client"

import { useController, useFormat } from "@eskais/app-sdk/react"
import { useTranslations } from "next-intl"
import { useId } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"

import { createMarginSimulator, MarginPreset, MarginTier } from "./margin-simulator-controller"

export function MarginSimulator() {
  const t = useTranslations("app.simulator")
  const fmt = useFormat({ currency: "EUR" })
  const { state: sim, actions } = useController(createMarginSimulator)
  const priceId = useId()
  const qtyId = useId()
  const discountId = useId()
  const rushId = useId()

  const badgeTone = sim.tier === MarginTier.loss ? "destructive" : sim.tier === MarginTier.tight ? "warning" : "success"

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-items">
          <div className="flex flex-col gap-inline">
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription>{t("description")}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-inline">
            <Badge tone={badgeTone} data-testid="margin-tier">
              {t(`tier.${sim.tier}`)} · {sim.marginPct}%
            </Badge>
            {sim.needsApproval ? (
              <Badge variant="outline" data-testid="margin-approval">
                {t("needsApproval")}
              </Badge>
            ) : null}
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-group">
        <div className="flex flex-wrap items-center gap-items">
          <Button variant="outline" size="sm" onClick={() => actions.applyPreset(MarginPreset.standard)}>
            {t("presets.standard")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => actions.applyPreset(MarginPreset.volume)}>
            {t("presets.volume")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => actions.applyPreset(MarginPreset.clearance)}>
            {t("presets.clearance")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => actions.reset()}>
            {t("reset")}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-group sm:grid-cols-3">
          <div className="flex flex-col gap-inline">
            <Label htmlFor={priceId}>{t("unitPrice")}</Label>
            <Input
              id={priceId}
              type="number"
              min={1}
              value={String(sim.unitPrice)}
              onChange={(event) => actions.setUnitPrice(Number(event.target.value))}
            />
          </div>
          <div className="flex flex-col gap-inline">
            <Label htmlFor={qtyId}>{t("quantity")}</Label>
            <Input
              id={qtyId}
              type="number"
              min={1}
              value={String(sim.quantity)}
              onChange={(event) => actions.setQuantity(Number(event.target.value))}
            />
          </div>
          <div className="flex flex-col gap-inline">
            <Label htmlFor={discountId}>{t("discount")}</Label>
            <Input
              id={discountId}
              type="number"
              min={0}
              max={60}
              value={String(sim.discountPct)}
              onChange={(event) => actions.setDiscountPct(Number(event.target.value))}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-group">
          <div className="flex items-center gap-inline">
            <Switch
              id={rushId}
              checked={sim.rushShipping}
              onCheckedChange={(checked) => actions.setRushShipping(checked)}
            />
            <Label htmlFor={rushId}>{t("rushShipping")}</Label>
          </div>
          <p className="font-mono text-body-sm" data-testid="margin-summary">
            {t("summary", {
              net: fmt.currency(sim.netRevenue),
              profit: fmt.currency(sim.profit),
            })}
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
