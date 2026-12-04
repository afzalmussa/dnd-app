// The spell being concentrated on, and the saving throw owed after damage.
// The player rolls the save at the table and says whether concentration held.

import { endConcentration } from '../../../shared/rules/casting'
import { useSheet } from '../SheetContext'

export function ConcentrationBar(props: { dc: number | undefined; onHeld: () => void }) {
  const { character, update } = useSheet()
  const spell = character.state.concentration
  if (!spell) return null
  return (
    <div className="concentration-bar" role="status">
      <span>Concentrating: <b>{spell.name}</b></span>
      <button className="small" onClick={() => update(endConcentration)}>End</button>
      {props.dc !== undefined && (
        <>
          <span className="warning">Concentration save DC {props.dc}</span>
          <button className="small good" onClick={props.onHeld}>Held</button>
          <button className="small danger" onClick={() => update(endConcentration)}>Lost</button>
        </>
      )}
    </div>
  )
}
