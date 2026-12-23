import { CopyIcon, KeyRoundIcon, LockIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { SafeVault, SafeVaultStatus } from "@/components/ui/safe-vault"

const combination = "27461333"

export default function SafeVaultDemo() {
  const [status, setStatus] = useState<SafeVaultStatus>("locked")
  const open = status === SafeVaultStatus.unlocked
  const [code, setCode] = useState("")
  const [missed, setMissed] = useState(false)

  const check = (entered: string) => {
    setMissed(entered !== combination)
    setStatus(entered === combination ? "unlocked" : "denied")
  }

  const unlock = () => {
    setCode(combination)
    check(combination)
  }

  return (
    <div className="flex w-full max-w-2xl flex-col gap-items">
      <div className="flex flex-wrap items-center justify-between gap-items">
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
      <SafeVault
        label="Vault"
        status={status}
        onStatusChange={setStatus}
        value={code}
        onValueChange={setCode}
        onComplete={check}
      >
        <div className="flex flex-col gap-items">
          <h3 className="text-title-sm">Recovery code</h3>
          <code className="font-mono text-body-sm">esk_demo_7cWm-P4vR-8eLk</code>
          <Button size="sm" variant="outline" className="w-fit">
            <CopyIcon />
            Copy
          </Button>
        </div>
      </SafeVault>
    </div>
  )
}
