export default function SeriesTooltip({ active, payload, label, labelFormatter, focus = new Set(), moreHint = 'tap or click teams to keep them in the tooltip', formatValue = value => value, nameFor = entry => entry.name ?? entry.dataKey }) {
  if (!active || !payload?.length) return null
  const focused = new Set([...focus].map(String))
  const picked = payload.filter(entry => entry.value != null && (!focused.size || focused.has(String(entry.dataKey))))
  const shown = [...picked].sort((a, b) => b.value - a.value).slice(0, 8)
  if (!shown.length) return null
  const more = picked.length - shown.length
  return <div className="bg-bg border border-rule rounded-[3px] px-2 py-1.5 text-xs shadow-sm whitespace-normal max-w-[min(20rem,calc(100vw-1rem))]">
    <div className="font-semibold mb-1">{labelFormatter ? labelFormatter(label, payload) : label}</div>
    {shown.map(entry => <div key={entry.dataKey} className="flex items-center gap-2 leading-5">
      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: entry.color ?? entry.stroke }} />
      <span className="flex-1 min-w-0 truncate">{nameFor(entry)}</span>
      <span className="num shrink-0 text-muted">{formatValue(entry.value)}</span>
    </div>)}
    {more > 0 && <div className="text-muted mt-1">+{more} more · {moreHint}</div>}
  </div>
}
