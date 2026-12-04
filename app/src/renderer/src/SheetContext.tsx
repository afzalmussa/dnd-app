// Shares the open character and the edit switch with every part of the sheet,
// so they don't have to be passed down through each component.

import { createContext, useContext } from 'react'
import type { CharacterFile } from '../../shared/schema/character'

export interface SheetContextValue {
  character: CharacterFile
  // Change the character: `update(c => { c.state.hpCurrent = 5 })`.
  // The function gets a copy, so it can change it directly.
  update: (change: (draft: CharacterFile) => void) => void
  editing: boolean
}

export const SheetContext = createContext<SheetContextValue | null>(null)

export function useSheet(): SheetContextValue {
  const value = useContext(SheetContext)
  if (!value) throw new Error('useSheet must be used inside the character sheet')
  return value
}
