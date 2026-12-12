import { headers } from "next/headers"

import { services } from "./resources"
import { backendUrl } from "./server-backend"

async function asThePerson(): Promise<Record<string, string>> {
  const request = await headers()
  return {
    cookie: request.get("cookie") ?? "",
    "accept-language": request.get("accept-language") ?? "",
  }
}

export const serverServices = services(backendUrl, asThePerson)
