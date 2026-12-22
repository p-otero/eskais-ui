import { useState } from "react"

import { DatePicker } from "@/components/ui/date-picker"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

const dateOrders = [
  { locale: "en-GB", label: "Day first" },
  { locale: "en-CA", label: "ISO" },
  { locale: "en-US", label: "Month first" },
] as const

type DateOrder = (typeof dateOrders)[number]["locale"]

export default function DatePickerDemo() {
  const [locale, setLocale] = useState<DateOrder>("en-GB")
  return (
    <div className="flex w-full max-w-xs flex-col gap-group">
      <SegmentedControl<DateOrder>
        aria-label="Date format"
        value={locale}
        onValueChange={(next) => next && setLocale(next)}
        className="self-start"
      >
        <SegmentedControlIndicator />
        {dateOrders.map((order) => (
          <SegmentedControlItem key={order.locale} value={order.locale}>
            {order.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <DatePicker label="Due date" defaultValue="2026-11-20" clearable locale={locale} />
      <DatePicker
        mode="range"
        labels={{ start: "Check in", end: "Check out" }}
        defaultValue={["2026-12-18", "2026-12-22"]}
        locale={locale}
      />
    </div>
  )
}
