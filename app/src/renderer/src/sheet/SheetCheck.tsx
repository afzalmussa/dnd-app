// "Check sheet": lists what the books give this character that the sheet lacks, and applies the ticked fixes.

import { useMemo, useState } from 'react'
import { assignKeepingGifts } from '../../../shared/rules/partyLoot'
import { applyFixes, checkSheet } from '../../../shared/rules/sheetCheck'
import { useRulesData } from '../rulesData'
import { useSheet } from '../SheetContext'

export function SheetCheck({ onClose }: { onClose: () => void }) {
  const { character, update } = useSheet()
  const { data, error } = useRulesData()
  const result = useMemo(() => (data ? checkSheet(character, data) : null), [data, character])
  const [skipped, setSkipped] = useState<string[]>([])
  const chosen = result?.fixes.filter((f) => !skipped.includes(f.id)) ?? []

  function apply() {
    const after = applyFixes(character, chosen)
    update((c) => { assignKeepingGifts(c, character, after) })
    onClose()
  }

  return (
    <div className="modal-backdrop">
      <div className="modal levelup">
        <header><h2>Check sheet against the books</h2><button className="small" onClick={onClose}>Close</button></header>
        <section>
          {error && <p className="error">{error}</p>}
          {!data && !error && <p className="muted">Loading the book data…</p>}
          {data && data.classes.length === 0 && <p className="error">No class data found. Run the book import first.</p>}
          {result && data!.classes.length > 0 && result.fixes.length === 0 && <p>Nothing missing.</p>}
          {(['Missing features', 'Always-prepared spells', 'Outdated spells'] as const).map((group) => {
            const fixes = result?.fixes.filter((f) => f.group === group) ?? []
            if (!fixes.length) return null
            return (
              <div className="requirement" key={group}>
                <h4>{group}</h4>
                {fixes.map((f) => (
                  <div key={f.id}>
                    <label>
                      <input type="checkbox" checked={!skipped.includes(f.id)}
                        onChange={(e) => setSkipped(e.target.checked ? skipped.filter((x) => x !== f.id) : [...skipped, f.id])} />
                      {f.label}
                    </label>
                    <details><summary className="muted small">details</summary><p className="small">{f.detail}</p></details>
                  </div>
                ))}
              </div>
            )
          })}
          {result?.warnings.map((w) => <p key={w} className="warning small">{w}</p>)}
        </section>
        <footer>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={chosen.length === 0} onClick={apply}>Apply {chosen.length} change{chosen.length === 1 ? '' : 's'}</button>
        </footer>
      </div>
    </div>
  )
}
