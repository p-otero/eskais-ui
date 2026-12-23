/** Where a page's sidebar runs: the full height of the window beside the top bar, or below the top bar. */
export const SidebarPlacement = {
  fullHeight: "full-height",
  belowTopbar: "below-topbar",
} as const
export type SidebarPlacement = (typeof SidebarPlacement)[keyof typeof SidebarPlacement]
