import { BellIcon, FolderIcon, HouseIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import {
  Combobox,
  ComboboxContent,
  ComboboxControl,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { List, ListItem } from "@/components/ui/list-item"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { Sidebar, SidebarGroup, SidebarItem } from "@/components/ui/sidebar"
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@/components/ui/slider"
import { StatusDot, StatusPill } from "@/components/ui/status-pill"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs"
import { Toggle } from "@/components/ui/toggle"
import type { Tone } from "@/lib/tone"

const variants = ["default", "secondary", "outline", "ghost", "destructive", "link"] as const
const tones: Tone[] = ["neutral", "info", "success", "warning", "destructive", "violet"]
const teams = [
  { value: "core", label: "Core" },
  { value: "data", label: "Data" },
]

function ContrastModesCheck() {
  return (
    <main className="flex flex-col gap-section p-inset-surface">
      <h1 className="text-display-sm tracking-tight">Contrast modes check</h1>
      <section aria-label="Buttons" className="flex flex-wrap items-center gap-items">
        {variants.map((variant) => (
          <Button key={variant} variant={variant} data-testid={`button-${variant}`}>
            {variant}
          </Button>
        ))}
        <Button variant="ghost" size="icon" aria-label="Notifications" data-testid="button-icon">
          <BellIcon />
        </Button>
        <Button disabled data-testid="button-disabled">
          Disabled
        </Button>
        <Button variant="outline" disabled data-testid="button-outline-disabled">
          Disabled outline
        </Button>
      </section>
      <section aria-label="Toggles" className="flex flex-wrap items-center gap-items">
        <Toggle data-testid="toggle-off">Bold</Toggle>
        <Toggle defaultPressed data-testid="toggle-on">
          Italic
        </Toggle>
        <Toggle variant="outline" data-testid="toggle-outline">
          Pin
        </Toggle>
      </section>
      <section aria-label="Choices" className="flex flex-wrap items-center gap-section">
        <Label>
          <Switch data-testid="switch-off" />
          Off switch
        </Label>
        <Label>
          <Switch defaultChecked data-testid="switch-on" />
          On switch
        </Label>
        <Label>
          <Switch disabled data-testid="switch-disabled" />
          Disabled switch
        </Label>
        <Label>
          <Checkbox data-testid="checkbox-off">
            <CheckboxIndicator />
          </Checkbox>
          Off checkbox
        </Label>
        <Label>
          <Checkbox defaultChecked data-testid="checkbox-on">
            <CheckboxIndicator />
          </Checkbox>
          On checkbox
        </Label>
        <Label>
          <Checkbox disabled data-testid="checkbox-disabled">
            <CheckboxIndicator />
          </Checkbox>
          Disabled checkbox
        </Label>
        <RadioGroup defaultValue="pro" aria-label="Plan" className="flex-row">
          <Label>
            <Radio value="hobby" data-testid="radio-off">
              <RadioIndicator />
            </Radio>
            Hobby
          </Label>
          <Label>
            <Radio value="pro" data-testid="radio-on">
              <RadioIndicator />
            </Radio>
            Pro
          </Label>
        </RadioGroup>
      </section>
      <section aria-label="Fields" className="grid max-w-3xl gap-group sm:grid-cols-2">
        <Field>
          <FieldLabel>Project name</FieldLabel>
          <Input data-testid="input" />
        </Field>
        <Field>
          <FieldLabel>Disabled name</FieldLabel>
          <Input disabled data-testid="input-disabled" />
        </Field>
        <Field>
          <FieldLabel>Team</FieldLabel>
          <Select options={teams} placeholder="Choose a team" />
        </Field>
        <Field>
          <FieldLabel>Owner</FieldLabel>
          <Combobox items={teams}>
            <ComboboxControl>
              <ComboboxInput />
              <ComboboxTrigger aria-label="Show owners" />
            </ComboboxControl>
            <ComboboxContent>
              <ComboboxList>
                {(state) =>
                  (state.items as typeof teams).map((option) => (
                    <ComboboxItem key={option.value} value={option.value}>
                      {option.label}
                    </ComboboxItem>
                  ))
                }
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </Field>
        <Slider defaultValue={[40]} aria-label="Volume">
          <SliderControl>
            <SliderTrack>
              <SliderIndicator />
              <SliderThumb aria-label="Volume" />
            </SliderTrack>
          </SliderControl>
        </Slider>
      </section>
      <section aria-label="Views" className="flex flex-wrap items-center gap-section">
        <Tabs defaultValue="overview">
          <TabsList aria-label="Project views">
            <TabsTab value="overview">Overview</TabsTab>
            <TabsTab value="activity">Activity</TabsTab>
          </TabsList>
        </Tabs>
        <SegmentedControl defaultValue="live" aria-label="Board mode">
          <SegmentedControlIndicator />
          <SegmentedControlItem value="live">Live</SegmentedControlItem>
          <SegmentedControlItem value="snapshot">Snapshot</SegmentedControlItem>
        </SegmentedControl>
      </section>
      <section aria-label="Statuses" className="flex flex-wrap items-center gap-items">
        {tones.map((tone) => (
          <StatusPill key={tone} tone={tone} dot>
            {tone}
          </StatusPill>
        ))}
        {tones.map((tone) => (
          <StatusDot key={tone} tone={tone} label={tone} />
        ))}
        <Badge>Default badge</Badge>
        <Badge variant="secondary">Secondary badge</Badge>
        {tones.map((tone) => (
          <Badge key={tone} tone={tone}>
            {tone}
          </Badge>
        ))}
      </section>
      <section aria-label="Navigation" className="grid max-w-3xl gap-section sm:grid-cols-2">
        <Sidebar label="Check navigation" trigger={false} className="h-48">
          <SidebarGroup label="Workspace">
            <SidebarItem href="#home" icon={<HouseIcon />} current>
              Home
            </SidebarItem>
            <SidebarItem href="#projects" icon={<FolderIcon />}>
              Projects
            </SidebarItem>
          </SidebarGroup>
        </Sidebar>
        <List aria-label="Devices">
          <ListItem id="kitchen" title="Kitchen" subtitle="Online" />
          <ListItem id="hall" title="Hall" subtitle="Offline" />
        </List>
      </section>
    </main>
  )
}

export { ContrastModesCheck }
