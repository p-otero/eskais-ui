import { CopyIcon, KeyRoundIcon, LockIcon, RotateCwIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { SafeVault, SafeVaultStatus } from "@/components/ui/safe-vault"

import { exposeInstrumentProbe } from "./instrument-probe"
import "../../../../registry/styles/safe-dial.css"
import "../../../../registry/styles/safe-vault.css"

exposeInstrumentProbe()

const combination = "27461333"
const demoKey = "esk_demo_51Hx9tQ2·7cWmP4·vR8eLk3N"

function SafeVaultDemo() {
  const [status, setStatus] = useState<SafeVaultStatus>("locked")
  const open = status === SafeVaultStatus.unlocked
  const [code, setCode] = useState("")
  const [missed, setMissed] = useState(false)
  const [copied, setCopied] = useState(false)

  const check = (entered: string) => {
    setMissed(entered !== combination)
    setStatus(entered === combination ? "unlocked" : "denied")
  }

  const unlock = () => {
    setCode(combination)
    check(combination)
  }

  return (
    <main className="flex min-h-dvh justify-center bg-background p-inset-surface text-foreground">
      <div className="flex w-full max-w-4xl flex-col gap-group">
        <header className="flex flex-wrap items-end justify-between gap-items">
          <h1 className="text-display-sm tracking-tight">Safe vault</h1>
          <div className="flex flex-wrap items-center gap-items">
            <p className="text-body-sm text-muted-foreground">
              {missed ? "That isn't it. " : null}
              Try <span className="font-mono text-foreground">27 · 46 · 13 · 33</span>
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={status === SafeVaultStatus.denied}
              onClick={open ? () => setStatus("locked") : unlock}
            >
              {open ? <LockIcon /> : <KeyRoundIcon />}
              {open ? "Close it" : "Open it"}
            </Button>
          </div>
        </header>
        <SafeVault
          label="Vault"
          status={status}
          onStatusChange={setStatus}
          value={code}
          onValueChange={setCode}
          onComplete={check}
        >
          <div className="flex flex-col gap-items">
            <span className="text-meta tracking-meta text-muted-foreground uppercase">Vault unlocked</span>
            <h2 className="text-title-sm">Production API key</h2>
            <code className="w-fit max-w-full truncate rounded-md bg-muted px-inset-chip py-inset-chip font-mono text-body-sm">
              {demoKey}
            </code>
            <div className="flex flex-wrap gap-items">
              <Button size="sm" onClick={() => setCopied(true)}>
                <CopyIcon />
                {copied ? "Copied" : "Copy"}
              </Button>
              <Button size="sm" variant="outline">
                <RotateCwIcon />
                Rotate
              </Button>
            </div>
          </div>
        </SafeVault>
        <p className="max-w-prose text-body-sm text-muted-foreground">
          Turn the dial and let go to enter each number, or focus it for the arrow keys, Enter and Backspace. A wrong
          code shakes the dial; the right one opens the door onto the key.
        </p>
      </div>
    </main>
  )
}

export { SafeVaultDemo }
