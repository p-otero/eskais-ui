import { appearanceScreenEn } from "../../src/i18n/catalog-en-appearance.ts"
import {
  assigneeEn,
  consentEn,
  editConflictEn,
  flowEn,
  scheduleEn,
  sessionEn,
  uploadEn,
  workflowEn,
} from "../../src/i18n/catalog-en-features.ts"
import { governanceEn } from "../../src/i18n/catalog-en-governance.ts"
import { historyEn } from "../../src/i18n/catalog-en-history.ts"
import { linesEn } from "../../src/i18n/catalog-en-lines.ts"
import { notificationsScreenEn } from "../../src/i18n/catalog-en-notifications.ts"
import { paletteEn } from "../../src/i18n/catalog-en-palette.ts"
import { importEn } from "../../src/i18n/catalog-en-import.ts"
import { languageEn, settingsScreenEn, workEn } from "../../src/i18n/catalog-en-parts.ts"
import { boardEn, dashboardEn, seriesEn, threadEn } from "../../src/i18n/catalog-en-records.ts"
import { handlerEn } from "../../src/i18n/catalog-en-refusals.ts"
import { tenantEn } from "../../src/i18n/catalog-en-tenant.ts"
import { viewSharingEn, viewsEn } from "../../src/i18n/catalog-en-views.ts"
import { catalogEn } from "../../src/i18n/catalog-en.ts"

/** The package's whole English, as locales/en.json holds it: the records' part and every feature's. */
export const englishCatalog = {
  ...catalogEn,
  ...viewsEn,
  ...importEn,
  flow: flowEn,
  consent: consentEn,
  palette: paletteEn,
  upload: uploadEn,
  lines: linesEn,
  board: boardEn,
  dashboard: dashboardEn,
  schedule: scheduleEn,
  history: historyEn,
  thread: threadEn,
  series: seriesEn,
  workflow: workflowEn,
  assignee: assigneeEn,
  governance: governanceEn,
  work: workEn,
  editConflict: editConflictEn,
  session: sessionEn,
  language: languageEn,
  tenant: tenantEn,
  viewSharing: viewSharingEn,
  handler: handlerEn,
  settingsScreen: settingsScreenEn,
  notificationsScreen: notificationsScreenEn,
  appearanceScreen: appearanceScreenEn,
}
