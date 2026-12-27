import { useEffect, useRef } from 'react'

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
        <select
          className="overflow-tabs-more"
          aria-label={`More ${label}`}
          value={overflow.includes(value) ? value : ''}
          onChange={event => event.target.value && onChange(event.target.value)}
        >
          <option value="">More</option>
          {overflow.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      )}
    </div>
  )
}
