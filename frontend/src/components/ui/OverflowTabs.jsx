import { useEffect, useRef } from 'react'
import CustomSelect from './CustomSelect.jsx'

/**
 * Few primary tabs; the rest live under one compact "More" picker so pages
 * do not turn into a long horizontal tab strip.
 */
export default function OverflowTabs({ primary, overflow = [], value, onChange, label, counts = {} }) {
  const barRef = useRef(null)
  const visible = primary.includes(value) || !overflow.includes(value)
    ? primary
    : [...primary, value]

  useEffect(() => {
    barRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
  }, [value])

  return (
    <div className="overflow-tabs" role="tablist" aria-label={label} ref={barRef}>
      {visible.map(name => (
        <button
          key={name}
          role="tab"
          aria-selected={value === name}
          className={value === name ? 'selected' : ''}
          onClick={() => onChange(name)}
        >
          {name}{counts[name] != null && <small>{counts[name]}</small>}
        </button>
      ))}
      {overflow.length > 0 && (
        <CustomSelect
          className="overflow-tabs-more"
          ariaLabel={`More ${label}`}
          placeholder="More"
          value={overflow.includes(value) ? value : ''}
          options={overflow.map(name => ({ value: name, label: name }))}
          onChange={onChange}
        />
      )}
    </div>
  )
}
