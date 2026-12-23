import { requestTenantEn } from "./catalog-en-refusals.ts"

export const tenantEn = {
  label: "Workspace",
  current: "Workspace: {name}",
  create: "New workspace",
  loading: "Loading workspaces…",
  unknown: "no workspace is named {name}",
  cantSwitch: "you can't switch to {name}",
  cantCreate: "you can't create a workspace",
  noCreate: "this app doesn't create workspaces",
  none: requestTenantEn.none,
  failed: "The workspaces couldn't load.",
}
