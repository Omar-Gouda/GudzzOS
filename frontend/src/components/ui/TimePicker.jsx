import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Clock3, X } from 'lucide-react'
import CustomSelect from './CustomSelect.jsx'

/** Accessible 24-hour value picker; its floating panel is portaled beyond modal overflow. */
export default function TimePicker({ value = '', onChange, label = 'Choose time', format24 = false, disabled = false, clearable = true }) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState(null)
  const root = useRef(null)
  const trigger = useRef(null)
  const popover = useRef(null)
  const [hourValue, minuteValue] = value ? value.split(':').map(Number) : [9, 0]
  const displayHour = format24 ? hourValue : hourValue % 12 || 12
  const period = hourValue >= 12 ? 'PM' : 'AM'
  const text = value ? `${String(displayHour).padStart(2, '0')}:${String(minuteValue).padStart(2, '0')}${format24 ? '' : ` ${period}`}` : 'Choose time'
  const hours = Array.from({ length: format24 ? 24 : 12 }, (_, index) => format24 ? index : index + 1)

  function placePopover() {
    const rect = trigger.current?.getBoundingClientRect()
    if (!rect) return
    const viewportWidth = document.documentElement.clientWidth
    const viewportHeight = document.documentElement.clientHeight
    const width = Math.min(350, viewportWidth - 24)
    const estimatedHeight = 104
    const top = viewportHeight - rect.bottom >= estimatedHeight + 12 ? rect.bottom + 8 : Math.max(12, rect.top - estimatedHeight - 8)
    const left = Math.max(12, Math.min(rect.left, viewportWidth - width - 12))
    setPosition({ top, left, width, maxHeight: viewportHeight - 24 })
  }
  function openPicker() { placePopover(); setOpen(true) }
  function choose(hour, minute, nextPeriod = period) {
    let normalizedHour = Number(hour)
    if (!format24) normalizedHour = normalizedHour % 12 + (nextPeriod === 'PM' ? 12 : 0)
    onChange(`${String(normalizedHour).padStart(2, '0')}:${String(Number(minute)).padStart(2, '0')}`)
  }

  useEffect(() => {
    if (!open) return undefined
    const outside = event => { if (!root.current?.contains(event.target) && !popover.current?.contains(event.target) && !event.target.closest?.('.custom-select-menu')) setOpen(false) }
    const escape = event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); trigger.current?.focus() } }
    const reposition = event => { if (!event.target?.closest?.('.custom-select-menu')) placePopover() }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    addEventListener('resize', reposition)
    addEventListener('scroll', reposition, true)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); removeEventListener('resize', reposition); removeEventListener('scroll', reposition, true) }
  }, [open])

  return <div className="time-picker" ref={root}>
    <button ref={trigger} type="button" className={`picker-trigger ${open ? 'open' : ''}`} aria-label={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => open ? setOpen(false) : openPicker()}><Clock3 size={15}/><span>{text}</span><ChevronDown size={13}/></button>
    {clearable && value && <button type="button" className="picker-clear" aria-label="Clear time" onClick={() => onChange('')}><X size={12}/></button>}
    {open && position && createPortal(<div ref={popover} className="time-popover glass-panel" style={position} role="dialog" aria-label="Time picker">
      <label><span>Hour</span><CustomSelect ariaLabel="Hour" value={displayHour} options={hours.map(hour => ({ value: hour, label: String(hour).padStart(2, '0') }))} onChange={value => choose(value, minuteValue)} /></label>
      <span className="time-colon">:</span>
      <label><span>Minute</span><CustomSelect ariaLabel="Minute" value={minuteValue} options={Array.from({ length: 60 }, (_, minute) => ({ value: minute, label: String(minute).padStart(2, '0') }))} onChange={value => choose(displayHour, value)} /></label>
      {!format24 && <label><span>Period</span><CustomSelect ariaLabel="AM or PM" value={period} options={[{value:'AM',label:'AM'},{value:'PM',label:'PM'}]} onChange={value => choose(displayHour, minuteValue, value)} /></label>}
      <button type="button" className="secondary-btn time-done" onClick={() => { setOpen(false); trigger.current?.focus() }}>Done</button>
    </div>, document.body)}
  </div>
}
