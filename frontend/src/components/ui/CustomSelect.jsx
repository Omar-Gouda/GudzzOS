import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'

/**
 * GudzzOS-styled selector replacing native <select> menus, which break the
 * gray glass identity on mobile. Same value/onChange contract.
 */
export default function CustomSelect({ value, options, onChange, ariaLabel, className = '', placeholder = 'Select' }) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState(null)
  const rootRef = useRef(null)
  const menuRef = useRef(null)
  const selected = options.find(option => String(option.value) === String(value))

  useEffect(() => {
    if (!open) return undefined
    menuRef.current?.querySelector('.selected')?.scrollIntoView({ block: 'center' })
    const close = event => {
      if (!rootRef.current?.contains(event.target)
        && !event.target.closest?.('.custom-select-menu')) setOpen(false)
    }
    const escape = event => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <span className={`custom-select ${className}`} ref={rootRef}>
      <button
        type="button"
        className="custom-select-button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect()
          setMenuStyle({
            position: 'fixed',
            top: Math.min(rect.bottom + 6, window.innerHeight - 280),
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 288)),
            minWidth: rect.width,
          })
          setOpen(current => !current)
        }}
      >
        <span>{selected?.label ?? placeholder}</span>
        <ChevronDown size={14} className={open ? 'open' : ''} />
      </button>
      {open && createPortal(
        <div ref={menuRef} className="custom-select-menu" role="listbox" aria-label={ariaLabel} style={menuStyle || undefined}>
          {options.map(option => {
            const active = String(option.value) === String(value)
            return (
              <button
                key={String(option.value)}
                type="button"
                role="option"
                aria-selected={active}
                className={active ? 'selected' : ''}
                onClick={() => { onChange(option.value); setOpen(false) }}
              >
                <span>{option.label}</span>
                {active && <Check size={14} />}
              </button>
            )
          })}
        </div>,
        document.body,
      )}
    </span>
  )
}
