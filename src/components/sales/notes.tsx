import { Link } from '@tanstack/react-router'
import { COMPANY_NOT_READY, type DocWarning } from '@/api/quotations'

/** An error message; the "company profile not ready" one gets a link to fix it. */
export function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
      {COMPANY_NOT_READY.test(message) && (
        <>
          {' '}
          <Link to="/settings/company" className="underline">Company profile</Link>
        </>
      )}
    </p>
  )
}

export function WarningsList({ warnings }: { warnings: DocWarning[] }) {
  if (warnings.length === 0) return null
  return (
    <ul aria-label="Warnings" className="list-disc pl-5 text-sm text-amber-700">
      {warnings.map((w, i) => <li key={`${w.code}-${w.line_no}-${i}`}>Line {w.line_no}: {w.message.replace(/^Line \d+:\s*/, '')}</li>)}
    </ul>
  )
}
