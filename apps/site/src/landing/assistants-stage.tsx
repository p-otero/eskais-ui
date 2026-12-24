import { ResourceFormMode } from "@eskais/app-sdk"

import { PageCopilot } from "@/components/ui/page-copilot"
import { PageGuide } from "@/components/ui/page-guide"
import { ProcessRecorder } from "@/components/ui/process-recorder"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { cssVars } from "@/lib/utils"

import { Backoffice, blockCustomer, customers } from "../examples/app-sdk-backoffice"
import { examples, propose } from "../examples/page-copilot"
import { addCustomer } from "../examples/page-guide"
import { AssistantKind } from "./assistant-kind"

const columns = ["name", { key: "email", editable: true }, { key: "status", editable: true }]
const actions = [blockCustomer]

// Spec: the panel is fixed to the window's edge, so the table clears only what it covers past the page's own margin.
const panelRoom = cssVars({ "--panel-room": "clamp(0rem, calc(59.5rem - 50vw), 24rem)" })

type AssistantsStageProps = { active: AssistantKind | null; onClose: () => void }

export default function AssistantsStage({ active, onClose }: AssistantsStageProps) {
  return (
    <Backoffice>
      {() => (
        <div
          data-panel={active === AssistantKind.recorder || active === AssistantKind.copilot ? "" : undefined}
          style={panelRoom}
          className="flex w-full min-w-0 flex-col gap-group data-panel:pe-(--panel-room) narrow:data-panel:pe-0"
        >
          <div>
            <ResourceForm resource={customers} mode={ResourceFormMode.dialog} draft={false} trigger="New customer" />
          </div>
          <ResourceTable
            resource={customers}
            columns={columns}
            rowActions={actions}
            bulkActions={actions}
            pageSize={5}
            className="w-full"
          />
          {active === AssistantKind.recorder && <ProcessRecorder onClose={onClose} />}
          {active === AssistantKind.copilot && <PageCopilot propose={propose} examples={examples} onClose={onClose} />}
          <PageGuide
            guides={[addCustomer]}
            list={false}
            active={active === AssistantKind.guide ? addCustomer.id : null}
            onActiveChange={(guide) => {
              if (guide === null) onClose()
            }}
          />
        </div>
      )}
    </Backoffice>
  )
}
