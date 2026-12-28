import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import CustomSelect from './CustomSelect.jsx'

const dateOnly = value => { if (!value) return null; const [year,month,day]=value.slice(0,10).split('-').map(Number); return new Date(year,month-1,day) }
const dateValue = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
const sameDay = (left,right) => left?.getFullYear()===right?.getFullYear()&&left?.getMonth()===right?.getMonth()&&left?.getDate()===right?.getDate()
const monthNames = Array.from({length:12},(_,month)=>new Date(2020,month,1).toLocaleDateString(undefined,{month:'long'}))

/** Custom keyboard-friendly date selector with local date-only values. */
export function DatePicker({ value = '', onChange, label = 'Choose date', placeholder = 'Select date', minDate = '', maxDate = '', disabledDates = [], disabled = false, clearable = false }) {
  const [open,setOpen]=useState(false)
  const [view,setView]=useState(()=>dateOnly(value)||new Date())
  const [focusDate,setFocusDate]=useState(()=>dateOnly(value)||new Date())
  const rootRef=useRef(null)
  useEffect(()=>{const outside=event=>{if(!rootRef.current?.contains(event.target)&&!event.target.closest?.('.custom-select-menu'))setOpen(false)};const key=event=>{if(event.key==='Escape')setOpen(false)};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key)}},[])
  const min=dateOnly(minDate),max=dateOnly(maxDate)
  const blocked=day=>Boolean((min&&day<new Date(min.getFullYear(),min.getMonth(),min.getDate()))||(max&&day>new Date(max.getFullYear(),max.getMonth(),max.getDate()))||disabledDates.includes(dateValue(day)))
  const shown=value?dateOnly(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):''
  return <div className="date-picker" ref={rootRef}>
    <button type="button" className={`picker-trigger ${open?'open':''}`} disabled={disabled} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={()=>{const next=dateOnly(value)||new Date();setView(next);setOpen(v=>!v);setFocusDate(next)}}><CalendarDays size={15}/><span>{shown||placeholder}</span></button>
    {clearable&&value&&<button type="button" className="picker-clear" aria-label="Clear date" onClick={()=>onChange('')}><X size={12}/></button>}
    {open&&<CalendarPopover value={value} view={view} setView={setView} focusDate={focusDate} setFocusDate={setFocusDate} blocked={blocked} onSelect={day=>{onChange(dateValue(day));setOpen(false)}} onClose={()=>setOpen(false)}/>}
  </div>
}

/** Calendar grid shared by DatePicker; Monday is the first weekday. */
export function CalendarPopover({ value, view, setView, focusDate, setFocusDate, blocked = () => false, onSelect, onClose }) {
  const gridRef = useRef(null)
  const selected=dateOnly(value);const days=useMemo(()=>{const first=new Date(view.getFullYear(),view.getMonth(),1);const offset=(first.getDay()+6)%7;return Array.from({length:42},(_,index)=>new Date(view.getFullYear(),view.getMonth(),index-offset+1))},[view])
  const shiftMonth=delta=>setView(current=>new Date(current.getFullYear(),current.getMonth()+delta,1))
  const moveFocus=delta=>{const next=new Date(focusDate);next.setDate(next.getDate()+delta);setFocusDate(next);setView(next);requestAnimationFrame(()=>gridRef.current?.querySelector(`[data-date="${dateValue(next)}"]`)?.focus())}
  const weekdays=Array.from({length:7},(_,i)=>new Date(2024,0,1+i).toLocaleDateString(undefined,{weekday:'short'}))
  return <div className="calendar-popover glass-panel" role="dialog" aria-label="Calendar date picker" onKeyDown={event=>{const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];if(delta){event.preventDefault();moveFocus(delta)}else if(event.key==='Enter'&&!blocked(focusDate)){event.preventDefault();onSelect(focusDate)}}}>
    <div className="calendar-popover-head"><button type="button" className="picker-icon" aria-label="Previous month" onClick={()=>shiftMonth(-1)}><ChevronLeft size={16}/></button><CustomSelect ariaLabel="Month" value={view.getMonth()} options={monthNames.map((month,index)=>({value:index,label:month}))} onChange={value=>setView(new Date(view.getFullYear(),Number(value),1))} /><CustomSelect ariaLabel="Year" value={view.getFullYear()} options={Array.from({length:201},(_,i)=>1900+i).map(year=>({value:year,label:String(year)}))} onChange={value=>setView(new Date(Number(value),view.getMonth(),1))} /><button type="button" className="picker-icon" aria-label="Next month" onClick={()=>shiftMonth(1)}><ChevronRight size={16}/></button><button type="button" className="picker-icon" aria-label="Close calendar" onClick={onClose}><X size={14}/></button></div>
    <div className="calendar-grid weekdays">{weekdays.map(day=><span key={day}>{day}</span>)}</div>
    <div className="calendar-grid day-grid" ref={gridRef}>{days.map(day=>{const outside=day.getMonth()!==view.getMonth();const isSelected=sameDay(day,selected);const isToday=sameDay(day,new Date());const isBlocked=blocked(day);return <button type="button" key={dateValue(day)} data-date={dateValue(day)} disabled={isBlocked} tabIndex={sameDay(day,focusDate)?0:-1} className={`${outside?'outside':''} ${isSelected?'selected':''} ${isToday?'today':''}`} aria-current={isToday?'date':undefined} aria-pressed={isSelected} aria-label={day.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'})} onFocus={()=>setFocusDate(day)} onClick={()=>onSelect(day)}>{day.getDate()}</button>})}</div>
    <div className="calendar-popover-foot"><button type="button" className="calendar-today" onClick={()=>{const now=new Date();if(!blocked(now))onSelect(now);else{setFocusDate(now);setView(now)}}}>Today</button><span>Use arrow keys to move</span></div>
  </div>
}

/** Pair of date pickers that keeps the range ordered. */
export function DateRangePicker({ startDate, endDate, onChange, label = 'Date range' }) {
  const start=startDate||'';const end=endDate||''
  return <div className="date-range-picker" role="group" aria-label={label}><DatePicker label="Start date" value={start} maxDate={end} placeholder="From" onChange={next=>onChange({startDate:next,endDate:end})}/><span aria-hidden="true">to</span><DatePicker label="End date" value={end} minDate={start} placeholder="To" clearable onChange={next=>onChange({startDate:start,endDate:next})}/></div>
}
