// A box for the result of a die rolled at the table, and a button that uses it.

import { useState } from 'react'
import { typedRoll } from '../../../shared/rules/typedRoll'
import { NumberInput } from './Inputs'

export function RollBox(props: { sides: number; label: string; button: string; onRoll: (n: number) => void }) {
  const [value, setValue] = useState<number | null>(null)
  const roll = typedRoll(value, props.sides)
  return (
    <form
      className="roll-box"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (roll === null) return
        props.onRoll(roll)
        setValue(null)
      }}
    >
      <NumberInput value={value} min={1} max={props.sides} title={props.label} placeholder={props.label} onChange={setValue} />
      <button className="small" disabled={roll === null}>{props.button}</button>
    </form>
  )
}
