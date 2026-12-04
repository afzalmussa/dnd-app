// Shown after a rest: the player types how many charges each item regained.

import { useState } from 'react'
import { regainCharges } from '../../../shared/rules/charges'
import { NumberInput } from '../common/Inputs'
import { useSheet } from '../SheetContext'

export function RechargeDialog(props: { ids: string[]; onClose: () => void }) {
  const { character, update } = useSheet()
  const [amounts, setAmounts] = useState<Record<string, number | null>>({})
  const items = character.inventory.filter((i) => i.charges && props.ids.includes(i.id))
  return (
    <div className="modal-backdrop">
      <form
        className="modal levelup recharge"
        role="dialog"
        aria-label="Regain charges"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          update((c) => items.forEach((i) => regainCharges(c, i.id, amounts[i.id] ?? null)))
          props.onClose()
        }}
      >
        <header><h2>Regain charges</h2></header>
        <section>
          <p>Type how many charges each item regained. Blank means all of them.</p>
          {items.map((item) => (
            <label key={item.id}>
              {item.name || 'Unnamed item'} ({Math.min(item.charges!.used, item.charges!.max)} of {item.charges!.max} used)
              <NumberInput value={amounts[item.id] ?? null} min={0} placeholder="All" onChange={(v) => setAmounts((a) => ({ ...a, [item.id]: v }))} />
            </label>
          ))}
        </section>
        <footer>
          <button type="button" onClick={props.onClose}>Skip</button>
          <button className="primary">Regain</button>
        </footer>
      </form>
    </div>
  )
}
