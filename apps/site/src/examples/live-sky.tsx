import { startTransition, useState } from "react"

import { LiveSky, type LiveSkySimulation } from "@/components/ui/live-sky"
import type { LiveSkyPhoto } from "@/components/ui/live-sky-photo"
import { LiveSkyPhotoUpload } from "@/components/ui/live-sky-photo-controls"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

import cebuSkyline from "../assets/cebu-skyline.jpg"

export const Background = {
  street: "street",
  photo: "photo",
} as const
export type Background = (typeof Background)[keyof typeof Background]

const rain: LiveSkySimulation["weather"] = {
  weatherCode: 63,
  precipitation: 2.4,
  rain: 2.4,
  cloudCover: 100,
  windSpeed: 22,
  temperature: 12,
}

const coruna = { latitude: 43.37, longitude: -8.4, name: "A Coruña" }
const cebu = { latitude: 10.33, longitude: 123.9, name: "Cebu City" }

const hourMs = 3_600_000
const solarNoonOn25November = (longitude: number) => Date.UTC(2026, 10, 25, 12) - (longitude / 15) * hourMs

// Perf: the press re-renders only this control, and the page follows in a transition. Checking it in the page's own
// render would lay out the whole page inside the press: the indicator measures the items in the commit that swaps the
// street for the photo.
function BackgroundControl({ value, onChange }: { value: Background; onChange: (next: Background) => void }) {
  const [checked, setChecked] = useState(value)
  return (
    <SegmentedControl<Background>
      aria-label="Background"
      value={checked}
      onValueChange={(next) => {
        if (!next) return
        setChecked(next)
        startTransition(() => onChange(next))
      }}
    >
      <SegmentedControlIndicator />
      <SegmentedControlItem value="street">Street</SegmentedControlItem>
      <SegmentedControlItem value="photo">Photo</SegmentedControlItem>
    </SegmentedControl>
  )
}

export default function LiveSkyDemo() {
  const [background, setBackground] = useState<Background>("street")
  const [photo, setPhoto] = useState<LiveSkyPhoto>({ src: cebuSkyline, heading: 200 })
  const [photoPlace, setPhotoPlace] = useState(cebu)
  const place = background === Background.photo ? photoPlace : coruna
  return (
    <div className="flex w-full max-w-3xl flex-col gap-items">
      <div className="flex flex-wrap items-center gap-items">
        <BackgroundControl value={background} onChange={setBackground} />
        {background === Background.photo ? (
          <LiveSkyPhotoUpload
            label="Use your own photo"
            onPhoto={(next, location) => {
              setPhoto(next)
              if (location) setPhotoPlace({ ...location, name: "Your photo" })
            }}
          />
        ) : null}
      </div>
      <LiveSky
        label={`Sky over ${place.name}`}
        locale="en"
        simulate={{ location: place, time: solarNoonOn25November(place.longitude), weather: rain }}
        photo={background === Background.photo ? photo : undefined}
        onPhotoChange={setPhoto}
      />
      {background === Background.photo ? (
        <p className="text-caption text-muted-foreground">
          Your photo is read on this device and never uploaded.
          {photo.src === cebuSkyline ? " Cebu City skyline by DisRaptor18, CC0, Wikimedia Commons." : null}
        </p>
      ) : null}
    </div>
  )
}
