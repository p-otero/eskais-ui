import { navPage } from "@eskais/app-sdk/next/server"

import { locale } from "../../../../../admin/messages"
import { nav } from "../../../../../admin/nav"
import { AppScreen } from "../../../../../admin/screen"
import { serverTenants } from "../../../../../admin/server-backend"
import { serverServices } from "../../../../../admin/server-services"
import { getSession, signInPath } from "../../../../../admin/session"

const page = navPage(nav, {
  tenant: serverTenants,
  render: () => <AppScreen />,
  session: getSession,
  signIn: signInPath,
  services: serverServices,
  locale,
})

export default page.Page
export const generateMetadata = page.generateMetadata
