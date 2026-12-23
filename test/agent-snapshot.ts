import { SnapshotTail } from "@/lib/page-step-agent"

/** A component on the page as an agent sees it: not one that left it, nor an entry the snapshot ends with. */
export const isOnPage = (entry: { offPage?: boolean; component: string }) =>
  entry.offPage !== true && entry.component !== SnapshotTail.more && entry.component !== SnapshotTail.closed

/** Picks the entries of one kind: `components.find(isComponent("dialog"))`. */
export const isComponent = (component: string) => (entry: { component: string }) => entry.component === component
