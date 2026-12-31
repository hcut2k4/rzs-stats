import InfoTip from './InfoTip'
import { PGWE_EXPLANATION, PGWE_LIMITS, PGWE_TIP } from '../utils/siteCopy'

export function chartContext(...lines) {
  return [
    { kind: 'summary', text: `${PGWE_EXPLANATION} ${PGWE_LIMITS}` },
    ...lines.filter(Boolean).map(text => ({ kind: 'legend', text })),
  ]
}

export function ChartHeader({ spec, children }) {
  return <>
    <h2 className="font-display font-bold uppercase text-2xl">{spec.name}</h2>
    <div className="font-semibold text-sm mb-1">{spec.qualifier}</div>
    <p className="text-sm text-muted">
      {PGWE_EXPLANATION} {PGWE_LIMITS} <InfoTip text={PGWE_TIP}>How it works</InfoTip>
    </p>
    <div className="flex flex-wrap items-center justify-between gap-2 my-2">
      <div className="text-sm">{spec.context.filter(block => block.kind === 'legend').map(({ text }) => <p key={text}>{text}</p>)}</div>
      {children}
    </div>
  </>
}

export function Axis({ ticks, label }) {
  return <>
    <div className="relative h-6 text-[10px] sm:text-xs text-muted num">
      {ticks.map((tick, i) => <span key={i} className={`absolute -translate-x-1/2 top-1 ${ticks.length > 5 && i % 2 ? 'hidden sm:block' : ''}`}
        style={{ left: `${100 * i / (ticks.length - 1)}%` }}>{tick}</span>)}
    </div>
    <div className="text-center text-xs font-semibold whitespace-nowrap">{label}</div>
  </>
}

export function Grid({ ticks }) {
  return ticks.map((tick, i) => <span key={i} aria-hidden="true"
    className={`absolute inset-y-0 border-l ${i === (ticks.length - 1) / 2 ? 'border-rule' : 'border-line'}`}
    style={{ left: `${100 * i / (ticks.length - 1)}%` }} />)
}
