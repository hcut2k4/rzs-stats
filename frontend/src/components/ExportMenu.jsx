import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { autoUpdate, flip, FloatingFocusManager, FloatingPortal, offset, shift, useClick, useDismiss, useFloating, useInteractions, useRole } from '@floating-ui/react'
import { copyAi, exportCsv, exportExcel } from '../utils/exportTable'
import { copyImage } from '../utils/tableImage'

const titles = {
  XLSX: 'Download every row of the table, in its current sort and columns, as an Excel workbook',
  CSV: 'Download every row of the table, in its current sort and columns, as CSV',
  PNG: 'Copy an image of this table (downloads instead if your browser can\'t copy images)',
  AI: 'Copy this table with column definitions, ready to paste into ChatGPT, Claude or Gemini',
}

export default function ExportMenu({ spec, className = '' }) {
  const [guideOpen, setGuideOpen] = useState(false)
  const { refs, floatingStyles, context } = useFloating({ open: guideOpen, onOpenChange: setGuideOpen, middleware: [offset(6), flip(), shift({ padding: 8 })], whileElementsMounted: autoUpdate })
  const { getReferenceProps, getFloatingProps } = useInteractions([useClick(context), useDismiss(context), useRole(context, { role: 'dialog' })])
  const guide = spec.guide === false ? [] : (spec.guide ?? spec.cols).filter(c => c.desc)
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const timer = useRef()
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; clearTimeout(timer.current) }
  }, [])

  const handleClick = async (e, label) => {
    e.preventDefault()
    e.stopPropagation()
    clearTimeout(timer.current)
    setBusy(true)
    let message
    try {
      const result = label === 'PNG' ? copyImage(spec.image ? spec : spec.imageSpec ?? spec) : label === 'AI' ? copyAi(spec) : label === 'XLSX' ? exportExcel(spec) : exportCsv(spec)
      const outcome = await result
      message = outcome === 'failed' ? 'Failed' : outcome === 'toobig' ? 'Too big — use CSV/AI' : outcome === 'copied' ? 'Copied' : 'Saved'
    } catch {
      message = 'Failed'
    }
    if (!mounted.current) return
    setBusy(false)
    setStatus({ label, message })
    timer.current = setTimeout(() => setStatus(null), 1600)
  }

  return (
    <div className={`flex items-center gap-1 ${className}`}>
      {guide.length > 0 && <><button type="button" ref={refs.setReference} {...getReferenceProps()} className="px-2 py-1 text-xs text-ink border-r border-rule">ⓘ Guide</button>
        {guideOpen && <FloatingPortal><FloatingFocusManager context={context} modal={false}><div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()} aria-label={`${spec.name} guide`} className="z-50 bg-surface border border-rule rounded p-4 text-sm text-ink w-[min(32rem,calc(100vw-1rem))] max-h-[70vh] overflow-y-auto">
          <div className="flex justify-between gap-4 mb-3"><h2 className="font-semibold">Columns</h2><button type="button" onClick={() => setGuideOpen(false)} aria-label="Close guide">Close</button></div>
          <dl>{guide.map((c, i) => <div key={i} className="mb-2">{c.group && c.group !== guide[i - 1]?.group && <h3 className="font-semibold mt-3 mb-1">{c.group}</h3>}<dt className="font-semibold">{c.label}</dt><dd className="text-muted">{c.desc}</dd></div>)}</dl>
          {spec.notes?.length > 0 && <><h3 className="font-semibold mt-4">Notes</h3>{spec.notes.map((note, i) => <p key={i} className="text-muted mt-1">{note}</p>)}</>}
          <h3 className="font-semibold mt-4">Exports</h3>{Object.entries(titles).map(([label, text]) => <p key={label} className="text-muted mt-1"><strong>{label}</strong>: {text}</p>)}
          <Link className="inline-block mt-4 text-accent underline" to="/about">Full methodology on About</Link>
        </div></FloatingFocusManager></FloatingPortal>}
      </>}
      {Object.keys(titles).map(label => (
        <button key={label} type="button" disabled={busy} onClick={e => handleClick(e, label)}
          className="px-2 py-1 text-xs text-muted hover:text-ink"
          title={titles[label]}>
          {status?.label === label ? status.message : label}
        </button>
      ))}
      <span className="sr-only" aria-live="polite">{status?.message}</span>
    </div>
  )
}
