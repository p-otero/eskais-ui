import { navPage } from "@eskais/app-sdk/next/server"

import { backend } from "../../../admin/backend"
import { nav } from "../../../admin/nav"
import { productsUrl } from "../../../admin/product-query"
import { AdminScreen } from "../../../admin/screen"
import { getSession, signInPath } from "../../../admin/session"
import { requestLocale } from "../../../i18n/locale"
import { appLocales } from "../../../i18n/locales"

const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  signIn: signInPath,
  services: { ...backend, "order-lines": backend.orderLines },
  view: (resource) => (resource.key === "products" ? { codec: productsUrl } : undefined),
  locale: async () => appLocales.get(await requestLocale()) ?? appLocales.default,
})

export default page.Page
export const generateMetadata = page.generateMetadata
