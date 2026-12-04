// A filterable list of options to tick, up to a count (one is a radio choice). Used by the level-up wizard and the creator.

import { useState } from 'react'

export function PickList(props: { options: { id: string; label: string; detail?: string }[]; count: number; value: string[]; onChange: (v: string[]) => void }) {
  const [filter, setFilter] = useState('')
  const shown = props.options.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase()))
  return (
    <div className="pick-list">
      <input type="text" className="text-input" placeholder="Type to filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="pick-count">{props.value.length}/{props.count} chosen</div>
      <div className="pick-options">
        {shown.map((o) => {
          const on = props.value.includes(o.id)
          const full = props.value.length >= props.count && !on
          return (
            <label key={o.id} className={`pick-option ${on ? 'on' : ''}`} title={o.detail}>
              <input
                type={props.count === 1 ? 'radio' : 'checkbox'}
                checked={on}
                disabled={full && props.count > 1}
                onChange={() => props.onChange(props.count === 1 ? [o.id] : on ? props.value.filter((x) => x !== o.id) : [...props.value, o.id])}
              />
              {o.label}
            </label>
          )
        })}
      </div>
    </div>
  )
}
