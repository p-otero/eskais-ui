import { RangeHistogramDemo } from "../sections/range-histogram-demo"

const params = new URLSearchParams(location.search)

/** Every state of the range histogram: its language and direction come from the address. */
function RangeHistogramCheck() {
  return (
    <main
      dir={params.get("dir") ?? undefined}
      className="flex min-h-dvh flex-col bg-background p-inset-surface narrow:p-inline"
    >
      <RangeHistogramDemo locale={params.get("locale") ?? "en-GB"} />
    </main>
  )
}

export { RangeHistogramCheck }
