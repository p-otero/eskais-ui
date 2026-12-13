import { VisibleText } from "@/components/ui/visible-text"

const samples = ["invoice_\u202Efdp.exe", "pay\u200Bpal.com", "total:\u00A0100", "מסמך: report.pdf"]

export default function VisibleTextDemo() {
  return (
    <ul className="flex w-full max-w-sm flex-col gap-items text-body">
      {samples.map((sample) => (
        <li key={sample} className="rounded-control border px-inset-item py-inset-item">
          <VisibleText text={sample} />
        </li>
      ))}
    </ul>
  )
}
