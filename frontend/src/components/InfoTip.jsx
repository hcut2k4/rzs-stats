import { Children, isValidElement, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, flip, hide, FloatingPortal, offset, shift, useFloating } from '@floating-ui/react'

let activeTip
let descriptionHost

const hostElement = () => descriptionHost ??= Object.assign(document.body.appendChild(document.createElement('div')), { hidden: true })

const childText = children => Children.toArray(children).map(child => isValidElement(child) ? childText(child.props.children) : String(child)).join('')

function TipPanel({ text, tip }) {
  const { refs, floatingStyles, middlewareData, isPositioned } = useFloating({
    open: true,
    elements: { reference: tip.reference },
    middleware: [offset(6), flip(), shift({ padding: 8 }), hide()],
    whileElementsMounted: autoUpdate,
  })
  useEffect(() => {
    if (isPositioned && middlewareData.hide?.referenceHidden) tip.change(false)
  }, [isPositioned, middlewareData.hide?.referenceHidden, tip])
  useEffect(() => {
    const document = tip.reference.ownerDocument
    const outside = event => {
      if (!tip.reference?.contains(event.target) && !refs.floating.current?.contains(event.target)) tip.change(false)
    }
    const escape = event => { if (event.key === 'Escape') tip.change(false) }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [tip, refs.floating])
  return <FloatingPortal><div ref={refs.setFloating} style={floatingStyles} onPointerEnter={tip.enterPanel} onPointerLeave={tip.handlers.onPointerLeave} onClick={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} aria-hidden="true" data-tip-panel className="relative before:absolute before:-inset-2 before:content-[''] z-50 bg-surface border border-rule text-ink text-sm rounded px-3 py-2 max-w-[min(20rem,calc(100vw-1rem))]">{text}</div></FloatingPortal>
}

export function useTip(text, { hoverOnly = false, descriptionInPlace = false } = {}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const controller = useRef(null)
  if (!controller.current) {
    const tip = { open: false, reference: null }
    tip.cancelClose = () => clearTimeout(tip.closeTimer)
    tip.enterPanel = () => { tip.hovered = true; tip.cancelClose() }
    tip.clearTimers = () => { clearTimeout(tip.openTimer); tip.cancelClose() }
    tip.change = next => {
      tip.clearTimers()
      if (next) {
        if (!tip.reference?.isConnected) return
        if (activeTip !== tip) activeTip?.change(false)
        activeTip = tip
      } else if (activeTip === tip) activeTip = undefined
      tip.open = next
      setOpen(next)
    }
    tip.setReference = node => {
      tip.reference = node
      if (!node) {
        tip.clearTimers()
        if (activeTip === tip) activeTip = undefined
      }
    }
    tip.handlers = {
      onPointerEnter(event) {
        if (event.pointerType !== 'mouse') return
        tip.hovered = true
        tip.cancelClose()
        if (!tip.open) {
          clearTimeout(tip.openTimer)
          tip.openTimer = setTimeout(() => tip.change(true), 150)
        }
      },
      onPointerLeave(event) {
        if (event.pointerType !== 'mouse') return
        tip.hovered = false
        tip.clearTimers()
        if (tip.open && !tip.focused) tip.closeTimer = setTimeout(() => {
          if (!tip.hovered && !tip.focused) tip.change(false)
        }, 100)
      },
      onPointerDown(event) { tip.pointerType = event.pointerType; tip.pointerFocus = true; tip.keyboardClick = false },
      onPointerUp() { tip.pointerFocus = false },
      onPointerCancel() { tip.pointerFocus = false },
      onFocus(event) {
        tip.focused = !tip.pointerFocus
        try { tip.focused &&= event.currentTarget.matches(':focus-visible') } catch {}
        if (tip.focused) tip.change(true)
      },
      onBlur() { tip.pointerFocus = false; tip.focused = false; tip.space = false; tip.keyboardClick = false; tip.change(false) },
      onClick(event) {
        const pointerType = tip.pointerType
        tip.pointerType = undefined
        if (tip.hoverOnly) return
        event.stopPropagation()
        if (tip.keyboardClick) { tip.keyboardClick = false; return }
        if (pointerType !== 'mouse') tip.change(!tip.open)
      },
      onKeyDown(event) {
        if (event.key === 'Escape') tip.change(false)
        if (tip.hoverOnly || !['Enter', ' '].includes(event.key)) return
        event.preventDefault()
        if (event.repeat) return
        tip.pointerType = undefined
        tip.keyboardClick = true
        if (event.key === 'Enter') tip.change(!tip.open)
        else tip.space = true
      },
      onKeyUp(event) {
        if (!tip.hoverOnly && event.key === ' ' && tip.space) {
          event.preventDefault()
          tip.space = false
          tip.change(!tip.open)
        }
        if (['Enter', ' '].includes(event.key)) queueMicrotask(() => { tip.keyboardClick = false })
      },
    }
    controller.current = tip
  }
  const tip = controller.current
  tip.hoverOnly = hoverOnly
  return {
    setReference: tip.setReference,
    getReferenceProps: (props = {}) => {
      const merged = { ...tip.handlers, ...props, 'aria-describedby': text ? id : undefined }
      for (const key of Object.keys(props)) {
        const handler = tip.handlers[key]
        if (handler) merged[key] = props[key] ? event => { props[key](event); if (!event.defaultPrevented) handler(event) } : handler
      }
      return merged
    },
    tipNode: text && <>{descriptionInPlace && <span id={id} hidden>{text}</span>}{!descriptionInPlace && createPortal(<span id={id}>{text}</span>, hostElement())}{open && <TipPanel text={text} tip={tip} />}</>,
  }
}

export default function InfoTip({ children, text, label, hoverOnly = false, className = '', descriptionInPlace = false }) {
  const name = label?.trim() || childText(children).trim()
  const { setReference, getReferenceProps, tipNode } = useTip(text, { hoverOnly, descriptionInPlace })
  if (!name) throw new Error('InfoTip requires a label for non-text children')
  return <><span ref={setReference} {...getReferenceProps({ role: hoverOnly ? undefined : 'button', tabIndex: 0, 'aria-label': name })} className={`${hoverOnly ? 'cursor-help' : 'info-tip cursor-help border-b border-dotted border-muted'} ${className}`}>{children}</span>{tipNode}</>
}
