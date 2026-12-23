import { DialogTrigger as DialogTriggerPart } from "@ui-sdk/react/dialog"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { StatusPill, StatusTone } from "@/components/ui/status-pill"

const projects = [
  { id: "apollo", name: "Apollo", owner: "Marta Ruiz", status: "On track", tone: StatusTone.success, due: "12 March" },
  { id: "hermes", name: "Hermes", owner: "Iván Costa", status: "At risk", tone: StatusTone.warning, due: "3 April" },
]

export default function MorphDemo() {
  return (
    <Dialog morph>
      <div className="grid w-full gap-items sm:grid-cols-2">
        {projects.map((project) => (
          <Card key={project.id} data-morph-source="" className="relative">
            <CardHeader>
              <CardTitle>
                <DialogTriggerPart
                  payload={project.id}
                  className="rounded-control text-start outline-none after:absolute after:inset-0 after:rounded-surface hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring"
                >
                  {project.name}
                </DialogTriggerPart>
              </CardTitle>
              <CardDescription>{project.owner}</CardDescription>
            </CardHeader>
            <CardContent>
              <StatusPill tone={project.tone}>{project.status}</StatusPill>
            </CardContent>
          </Card>
        ))}
      </div>
      <DialogBackdrop />
      <DialogContent size="sm">
        {({ payload }) => {
          const project = projects.find((candidate) => candidate.id === payload)
          if (!project) return null
          return (
            <>
              <DialogHeader>
                <DialogTitle>{project.name}</DialogTitle>
                <DialogDescription>Owned by {project.owner}</DialogDescription>
              </DialogHeader>
              <DialogBody>
                <StatusPill tone={project.tone}>{project.status}</StatusPill>
                <p className="text-body">Due on {project.due}.</p>
              </DialogBody>
              <DialogFooter>
                <DialogClose variant="default">Done</DialogClose>
              </DialogFooter>
            </>
          )
        }}
      </DialogContent>
    </Dialog>
  )
}
