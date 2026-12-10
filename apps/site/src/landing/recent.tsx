import { lazy } from "react"

import { Bento, BentoTile } from "@/components/ui/bento"
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { SectionHeading } from "@/components/ui/section-heading"

import { linkTo } from "../router"
import { Deferred } from "./deferred"
import { PreviewScope } from "./preview-scope"

const AgentChatDemo = lazy(() => import("./agent-chat-demo"))

const tileLink = (route: string) => {
  const { href, onNavigate } = linkTo(route)
  return { href, onFollow: onNavigate }
}

function AgentChatTile() {
  return (
    <BentoTile
      eyebrow="Agent chat"
      title="Blocks for an agent's conversation"
      description="Press Send: the reply streams as Markdown while Send turns into Stop, and the tool call it proposes waits for you to approve it."
      span={4}
      {...tileLink("/docs/components/conversation")}
    >
      <Deferred className="h-124">
        <AgentChatDemo />
      </Deferred>
    </BentoTile>
  )
}

function DialogTile() {
  return (
    <BentoTile
      eyebrow="Dialogs"
      title="Close and maximize, built in"
      description="Every dialog has a close button and can fill the visible viewport, inside the safe areas, and back. Both stay last in the tab order."
      span={2}
      {...tileLink("/docs/components/dialog")}
    >
      <Dialog>
        <DialogTrigger variant="outline" className="mt-auto self-start">
          Open a dialog
        </DialogTrigger>
        <DialogBackdrop />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Release notes</DialogTitle>
            <DialogDescription>Use the button beside the close button to maximize this dialog.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose>Done</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </BentoTile>
  )
}

const links = [
  {
    eyebrow: "Terminal",
    title: "xterm.js in your theme",
    description:
      "Search, web links and resize, connected to a PTY over a WebSocket or Electron IPC. It knows nothing about the process.",
    route: "/docs/components/terminal",
  },
  {
    eyebrow: "Shell",
    title: "A full-height sidebar",
    description:
      "The sidebar spans the page, headed by its brand with the account menu at its foot; the topbar sits over the main column.",
    route: "/docs/components/shell",
  },
  {
    eyebrow: "Lint rules",
    title: "Catch what Tailwind drops",
    description:
      "Theme utilities that don't exist, floating elevation on in-page cards, long action labels and the primary action's place.",
    route: "/docs/installation#lint",
  },
]

function Recent() {
  return (
    <section aria-labelledby="recent-title" className="flex flex-col gap-section py-section">
      <SectionHeading headingId="recent-title" eyebrow="Recently added" title="Chat, terminals and app chrome." />
      <PreviewScope>
        <Bento columns={6}>
          <AgentChatTile />
          <DialogTile />
          {links.map((link) => (
            <BentoTile
              key={link.route}
              eyebrow={link.eyebrow}
              title={link.title}
              description={link.description}
              span={2}
              {...tileLink(link.route)}
            />
          ))}
        </Bento>
      </PreviewScope>
    </section>
  )
}

export { Recent }
