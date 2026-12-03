import { NavScreen } from "@/components/ui/nav-screen"

import { Backoffice } from "./app-sdk-backoffice"

export default function NavScreenDemo() {
  return (
    <Backoffice path="/customers/3">
      {(nav) => (
        <div className="w-full">
          <NavScreen nav={nav} />
        </div>
      )}
    </Backoffice>
  )
}
