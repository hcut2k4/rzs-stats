import { Children, isValidElement, useEffect, useId, useState } from 'react'
import { autoUpdate, flip, FloatingPortal, offset, safePolygon, shift, useClick, useDismiss, useFloating, useFocus, useHover, useInteractions } from '@floating-ui/react'

let activeTip

const childText = children => Children.toArray(children).map(child => isValidElement(child) ? childText(child.props.children) : String(child)).join('')

export function useTip(text, { hoverOnly = false, descriptionInPlace = false } = {}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const close = () => setOpen(false)
  const floating = useFloating({
    open,
    onOpenChange(next) {
      if (next) {
        activeTip?.close()
        activeTip = { id, close }
      } else if (activeTip?.id === id) activeTip = undefined
      setOpen(next)
    },
    middleware: [offset(6), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  })
  useEffect(() => () => { if (activeTip?.id === id) activeTip = undefined }, [id])
  const hover = useHover(floating.context, { mouseOnly: true, move: false, delay: { open: 150 }, handleClose: safePolygon() })
  const click = useClick(floating.context, { enabled: !hoverOnly, ignoreMouse: true })
  const focus = useFocus(floating.context, { visibleOnly: true })
  const dismiss = useDismiss(floating.context, { ancestorScroll: true })
  const interactions = useInteractions([hover, click, focus, dismiss])
  return {
    setReference: floating.refs.setReference,
    getReferenceProps: props => interactions.getReferenceProps({ ...props, 'aria-describedby': text ? id : undefined }),
    tipNode: text && <>{descriptionInPlace && <span id={id} hidden>{text}</span>}<FloatingPortal>{!descriptionInPlace && <span id={id} hidden>{text}</span>}{open && <div ref={floating.refs.setFloating} style={floating.floatingStyles} {...interactions.getFloatingProps()} aria-hidden="true" data-tip-panel className="z-50 bg-surface border border-rule text-ink text-sm rounded px-3 py-2 max-w-[min(20rem,calc(100vw-1rem))]">{text}</div>}</FloatingPortal></>,
  }
}

export default function InfoTip({ children, text, label, hoverOnly = false, className = '', descriptionInPlace = false }) {
  const name = label?.trim() || childText(children).trim()
  const { setReference, getReferenceProps, tipNode } = useTip(text, { hoverOnly, descriptionInPlace })
  if (!name) throw new Error('InfoTip requires a label for non-text children')
  return <><span ref={setReference} {...getReferenceProps({ role: hoverOnly ? undefined : 'button', tabIndex: 0, 'aria-label': name, onClick: hoverOnly ? undefined : e => e.stopPropagation() })} className={`${hoverOnly ? 'cursor-help' : 'info-tip cursor-help border-b border-dotted border-muted'} ${className}`}>{children}</span>{tipNode}</>
}
