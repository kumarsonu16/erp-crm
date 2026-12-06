import { Paperclip, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/** Drag-drop / file / camera picker for payment proof. Non-cash modes hint that proof is expected. */
export function ProofField({ file, onFile, mode, error }: { file: File | null; onFile: (f: File | null) => void; mode: string; error?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const needs = mode !== 'cash'
  return (
    <div className="flex flex-col gap-1.5">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}
        className={cn('flex flex-wrap items-center gap-3 rounded-md border border-dashed border-input px-3 py-2.5 text-sm', over && 'border-primary bg-accent')}
      >
        {file ? (
          <span className="inline-flex items-center gap-2 font-medium">
            <Paperclip className="h-4 w-4 text-muted-foreground" aria-hidden /> {file.name}
            <button type="button" aria-label="Remove proof" onClick={() => { onFile(null); if (input.current) input.current.value = '' }} className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted">
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => input.current?.click()} className="cursor-pointer text-muted-foreground hover:text-foreground">
            Drop a photo or PDF, or click to choose
          </button>
        )}
        <input ref={input} type="file" aria-label="Proof file" accept="image/*,application/pdf" capture="environment" className="sr-only" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      </div>
      {needs && !file && <p className="text-xs text-warning">UPI, bank and cheque need proof — you can save now and attach later.</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
