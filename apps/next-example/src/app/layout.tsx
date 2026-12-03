import type { Metadata } from "next"
import type { ReactNode } from "react"

import "./globals.css"

export const metadata: Metadata = {
  title: { template: "%s · Backoffice", default: "Backoffice" },
  description: "App SDK on the Next.js App Router: clientes, pedidos y países.",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  )
}
