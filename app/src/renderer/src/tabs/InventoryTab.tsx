// Inventory tab. Always editable, because items and coins change during play.

import { newId } from '../../../shared/character'
import { useEffect, useState } from 'react'
import type { ItemInfo } from '../../../shared/api'
import { canAttune, MAX_ATTUNED } from '../../../shared/rules/charges'
import { removeItem } from '../../../shared/rules/infusions'
import { attunedCount, capacity, isOverCapacity, totalWeight } from '../../../shared/rules/inventory'
import type { Coins, InventoryItem } from '../../../shared/schema/character'
import { NumberInput, Section, TextInput, UsesTracker } from '../common/Inputs'
import { useSheet } from '../SheetContext'

const COINS: { key: keyof Coins; label: string }[] = [
  { key: 'cp', label: 'CP' },
  { key: 'sp', label: 'SP' },
  { key: 'ep', label: 'EP' },
  { key: 'gp', label: 'GP' },
  { key: 'pp', label: 'PP' }
]

export function InventoryTab() {
  const { character, update } = useSheet()
  const [known, setKnown] = useState<ItemInfo[]>([])
  const [blocked, setBlocked] = useState(false)
  useEffect(() => setBlocked(false), [character.id])
  useEffect(() => {
    window.api.listItems().then(setKnown).catch(() => setKnown([]))
  }, [])

  function attune(index: number, on: boolean) {
    const refused = on && !canAttune(character, character.inventory[index].id)
    setBlocked(refused)
    if (!refused) update((c) => { c.inventory[index].attuned = on })
  }

  // Picking a name from the list fills in the weight from the book data (only if the weight is still 0).
  function nameChanged(index: number, name: string) {
    const match = known.find((item) => item.name.toLowerCase() === name.trim().toLowerCase())
    update((c) => {
      const row = c.inventory[index]
      row.name = name
      if (match) {
        row.itemId = match.id
        if (row.weight === 0 && match.weight !== null) row.weight = match.weight
        if (!row.charges && match.charges) row.charges = { max: match.charges, used: 0, resetOn: 'long' }
        // A magic item says its rarity and whether it needs attunement (the 3-item limit is on this tab).
        if (!row.notes && match.rarity) row.notes = `${match.rarity}${match.attunement ? ', requires attunement' : ''}`
      }
    })
  }

  return (
    <div className="tab-body">
      <Section title="Coins">
        <div className="coins">
          {COINS.map((coin) => (
            <label key={coin.key}>
              {coin.label}
              <NumberInput value={character.coins[coin.key]} min={0} onChange={(v) => update((c) => { c.coins[coin.key] = Math.max(0, v ?? 0) })} />
            </label>
          ))}
        </div>
      </Section>

      <Section
        title="Items"
        actions={
          <button
            className="small"
            onClick={() =>
              update((c) => {
                c.inventory.push({ id: newId(), itemId: null, name: '', quantity: 1, weight: 0, equipped: false, attuned: false, notes: '' })
              })
            }
          >
            Add item
          </button>
        }
      >
        <table className="inventory">
          <thead>
            <tr>
              <th title="Equipped">Eq.</th>
              <th>Name</th>
              <th>Qty</th>
              <th>Weight (lb each)</th>
              <th title="Attuned">Att.</th>
              <th>Notes</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {character.inventory.map((item, i) => (
              <tr key={item.id}>
                <td><input type="checkbox" checked={item.equipped} onChange={(e) => update((c) => { c.inventory[i].equipped = e.target.checked })} /></td>
                <td><input type="text" className="text-input" list="known-items" value={item.name} placeholder="Item name" onChange={(e) => nameChanged(i, e.target.value)} /></td>
                <td><NumberInput value={item.quantity} min={0} onChange={(v) => update((c) => { c.inventory[i].quantity = Math.max(0, v ?? 0) })} /></td>
                <td><NumberInput value={item.weight} min={0} onChange={(v) => update((c) => { c.inventory[i].weight = Math.max(0, v ?? 0) })} /></td>
                <td><input type="checkbox" checked={item.attuned} onChange={(e) => attune(i, e.target.checked)} /></td>
                <td>
                  <TextInput value={item.notes} onChange={(v) => update((c) => { c.inventory[i].notes = v })} />
                  {character.infusions?.filter((x) => x.itemRowId === item.id).map((x) => <span className="chip" key={x.id}>Infused: {x.name}</span>)}
                  <Charges item={item} index={i} />
                </td>
                <td><button className="small danger" title="Remove item" onClick={() => update((c) => { removeItem(c, item.id) })}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <datalist id="known-items">
          {known.map((item) => <option key={item.id} value={item.name} />)}
        </datalist>
        <div className={`inventory-totals ${isOverCapacity(character) ? 'over' : ''}`}>
          <span title="Carry limit is Strength x 15 lb (2024 PHB). Drag, lift or push up to Strength x 30 lb.">
            Carried: {totalWeight(character)} / {capacity(character).carry} lb
            {isOverCapacity(character) ? ' (over the limit)' : ''}
          </span>
          <span>Drag, lift or push: {capacity(character).dragLiftPush} lb</span>
          <span>Attuned items: {attunedCount(character)}</span>
        </div>
        {blocked && <div className="warning" role="alert">Only {MAX_ATTUNED} items can be attuned.</div>}
        {attunedCount(character) > MAX_ATTUNED && <div className="warning">More than {MAX_ATTUNED} items are attuned.</div>}
      </Section>
    </div>
  )
}

// Charges of one item: the maximum, when they come back, and a box to tick for each one used.
function Charges(props: { item: InventoryItem; index: number }) {
  const { update } = useSheet()
  const { item, index } = props
  const charges = item.charges
  if (!charges) {
    return (
      <button className="small" onClick={() => update((c) => { c.inventory[index].charges = { max: 1, used: 0, resetOn: 'long' } })}>
        Add charges
      </button>
    )
  }
  return (
    <div className="item-charges">
      <label>
        Charges
        <NumberInput value={charges.max} min={1} onChange={(v) => { if (v !== null && v >= 1) update((c) => { c.inventory[index].charges!.max = Math.floor(v) }) }} />
      </label>
      <select aria-label="Charges return" value={charges.resetOn} onChange={(e) => update((c) => { c.inventory[index].charges!.resetOn = e.target.value as typeof charges.resetOn })}>
        <option value="short">Return on a short rest</option>
        <option value="long">Return on a long rest</option>
        <option value="none">Return by hand</option>
      </select>
      <UsesTracker max={charges.max} used={Math.min(charges.used, charges.max)} label={`${item.name} charges`} onChange={(used) => update((c) => { c.inventory[index].charges!.used = used })} />
      <button className="small" title="Remove charges" onClick={() => update((c) => { delete c.inventory[index].charges })}>No charges</button>
    </div>
  )
}
