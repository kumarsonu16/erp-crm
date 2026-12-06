import { Link } from '@tanstack/react-router'
import { AlertCircle, AlertTriangle } from 'lucide-react'
import { COMPANY_NOT_READY, type DocWarning } from '@/api/quotations'

/** An error message; the "company profile not ready" one gets a link to fix it. */
export function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-[#fecaca] bg-destructive-soft px-3 py-2.5 text-sm text-destructive">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>
        {message}
        {COMPANY_NOT_READY.test(message) && (
          <>
            {' '}
            <Link to="/settings/company" className="font-medium underline">Company profile</Link>
          </>
        )}
      </span>
    </p>
  )
}

export function WarningsList({ warnings }: { warnings: DocWarning[] }) {
  if (warnings.length === 0) return null
  return (
    <div className="flex items-start gap-2 rounded-lg border border-[#fde68a] bg-warning-soft px-3 py-2.5 text-sm text-warning">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <ul aria-label="Warnings" className="flex flex-col gap-0.5">
        {warnings.map((w, i) => <li key={`${w.code}-${w.line_no}-${i}`}>Line {w.line_no}: {w.message.replace(/^Line \d+:\s*/, '')}</li>)}
      </ul>
    </div>
  )
}
