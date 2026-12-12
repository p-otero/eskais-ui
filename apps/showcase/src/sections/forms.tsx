import { CircleExclamationPointIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Label } from "@/components/ui/label"
import { Meter, MeterLabel, MeterRing, MeterTrack, MeterValue } from "@/components/ui/meter"
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@/components/ui/number-input"
import { OTPInput, OTPInputGroup, OTPInputSeparator, OTPInputSlot } from "@/components/ui/otp-input"
import { Progress, ProgressLabel, ProgressTrack, ProgressValue } from "@/components/ui/progress"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack, SliderValue } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup } from "@/components/ui/toggle-group"

import { Section } from "../section"
import { SignaturePadSection } from "./signature-pad"
import { VoiceInputSection } from "./voice-input"

const plans = [
  { value: "hobby", label: "Hobby" },
  { value: "pro", label: "Pro" },
  { value: "team", label: "Team" },
]

const alerts = [
  { tone: "neutral", title: "Maintenance window", description: "Deploys pause on Sunday from 02:00 to 03:00 UTC." },
  { tone: "info", title: "Builds are queued", description: "Three builds run ahead of yours." },
  { tone: "success", title: "Deployed", description: "Apollo is live on the production domain." },
  { tone: "warning", title: "Quota almost used", description: "New runs pause when the month's quota runs out." },
  { tone: "destructive", title: "Deploy failed", description: "The build exited with code 1. See the log." },
  { tone: "violet", title: "Design review", description: "A category, not a status: tagged for the design team." },
] as const

function Controls() {
  return (
    <div className="grid w-full gap-6 sm:grid-cols-2">
      <Field>
        <FieldLabel>Plan</FieldLabel>
        <RadioGroup defaultValue="pro">
          {plans.map((plan) => (
            <Label key={plan.value}>
              <Radio value={plan.value}>
                <RadioIndicator />
              </Radio>
              <span>{plan.label}</span>
            </Label>
          ))}
        </RadioGroup>
      </Field>

      <div className="flex flex-col gap-4">
        <Field>
          <Switch defaultChecked />
          <FieldLabel>Email me when a deploy fails</FieldLabel>
        </Field>
        <Field>
          <FieldLabel>Text formatting</FieldLabel>
          <ToggleGroup multiple defaultValue={["bold"]}>
            <Toggle value="bold">Bold</Toggle>
            <Toggle value="italic">Italic</Toggle>
            <Toggle value="code">Code</Toggle>
          </ToggleGroup>
        </Field>
        <Toggle variant="outline" className="w-fit">
          Pin project
        </Toggle>
      </div>

      <Field>
        <Slider defaultValue={[20, 80]} format={{ style: "currency", currency: "USD", maximumFractionDigits: 0 }}>
          <div className="flex justify-between">
            <FieldLabel>Price range</FieldLabel>
            <SliderValue />
          </div>
          <SliderControl>
            <SliderTrack>
              <SliderIndicator />
              <SliderThumb index={0} aria-label="Minimum price" />
              <SliderThumb index={1} aria-label="Maximum price" />
            </SliderTrack>
          </SliderControl>
        </Slider>
      </Field>

      <Field>
        <FieldLabel>Seats</FieldLabel>
        <NumberInput defaultValue={3} min={1} max={50}>
          <NumberInputGroup className="max-w-40">
            <NumberInputDecrement aria-label="Remove a seat" />
            <NumberInputControl />
            <NumberInputIncrement aria-label="Add a seat" />
          </NumberInputGroup>
        </NumberInput>
        <FieldDescription>Between 1 and 50.</FieldDescription>
      </Field>

      <Field>
        <FieldLabel>Verification code</FieldLabel>
        <OTPInput maxLength={6}>
          <OTPInputGroup>
            {[0, 1, 2].map((index) => (
              <OTPInputSlot key={index} index={index} />
            ))}
          </OTPInputGroup>
          <OTPInputSeparator />
          <OTPInputGroup>
            {[3, 4, 5].map((index) => (
              <OTPInputSlot key={index} index={index} />
            ))}
          </OTPInputGroup>
        </OTPInput>
      </Field>

      <div className="flex flex-col gap-4">
        <Progress value={40}>
          <ProgressLabel>Uploading report.pdf</ProgressLabel>
          <ProgressValue />
          <ProgressTrack />
        </Progress>
        <Meter value={68}>
          <MeterLabel>Storage used</MeterLabel>
          <MeterValue />
          <MeterTrack />
        </Meter>
        <Meter value={92} tone="warning">
          <MeterLabel>Build minutes used</MeterLabel>
          <MeterValue />
          <MeterTrack />
        </Meter>
        <div className="flex flex-wrap items-end gap-section">
          <Meter variant="ring" value={68}>
            <MeterRing size="sm" />
            <MeterLabel>Storage</MeterLabel>
          </Meter>
          <Meter variant="ring" value={92} tone="warning">
            <MeterRing />
            <MeterLabel>Build minutes</MeterLabel>
          </Meter>
          <Meter variant="ring" value={40} tone="success">
            <MeterRing size="lg" />
            <MeterLabel>Seats</MeterLabel>
          </Meter>
        </div>
      </div>
    </div>
  )
}

function FormsSection() {
  return (
    <>
      <FormControlsSection />
      <VoiceInputSection />
      <SignaturePadSection />
    </>
  )
}

function FormControlsSection() {
  return (
    <Section
      title="Form controls"
      description="Radio group, switch, slider, toggles, number and code inputs, progress, meter and alerts. Every control is named by its Field label."
    >
      <Controls />
      <div className="grid w-full gap-3 sm:grid-cols-2">
        {alerts.map((alert) => (
          <Alert key={alert.tone} tone={alert.tone}>
            <AlertTitle>{alert.title}</AlertTitle>
            <AlertDescription>{alert.description}</AlertDescription>
          </Alert>
        ))}
        <Alert
          tone="destructive"
          className="sm:col-span-2"
          action={
            <Button size="sm" variant="outline">
              Retry upload
            </Button>
          }
        >
          <CircleExclamationPointIcon />
          <AlertTitle>Upload of quarterly-report-final-v12-reviewed-approved-signed.pdf failed</AlertTitle>
          <AlertDescription>
            The file at
            https://storage.example.com/uploads/2026/11/quarterly-report-final-v12-reviewed-approved-signed.pdf timed
            out. The action moves below the text when the alert is narrow.
          </AlertDescription>
        </Alert>
      </div>
    </Section>
  )
}

export { FormsSection }
