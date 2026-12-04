import { fromNextIntl } from "@eskais/app-sdk"
import { navPage } from "@eskais/app-sdk/next/server"
import { getLocale, getTranslations } from "next-intl/server"

import { backend } from "../../../admin/backend"
import { nav } from "../../../admin/nav"
import { AdminScreen } from "../../../admin/screen"
import { getSession } from "../../../admin/session"

const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  services: { ...backend, "order-lines": backend.orderLines },
  locale: async () => fromNextIntl(await getTranslations("eskais"), { locale: await getLocale() }),
})

export default page.Page
export const generateMetadata = page.generateMetadata
