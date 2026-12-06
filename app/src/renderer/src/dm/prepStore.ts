// The campaign's DM prep as the screen sees it. There is one copy for the whole window, so two
// quick changes build on each other instead of the later save dropping the earlier one.
// shortcut: two copies of the app open on one profile would overwrite each other's prep; add a single-instance lock if that happens.

import { useEffect, useSyncExternalStore } from 'react'
import { emptyPrep, type DmPrep } from '../../../shared/rules/dmPrep'

let state = { prep: emptyPrep(), error: '', loaded: false }
let loading: Promise<boolean> | null = null
const listeners = new Set<() => void>()

function set(prep: DmPrep, error: string, loaded = state.loaded): void {
  state = { prep, error, loaded }
  for (const l of listeners) l()
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

// A failed read is tried again next time; until one works nothing is saved over the file.
function load(): Promise<boolean> {
  return (loading ??= window.api.getDmPrep().then(
    (prep) => { set(prep, '', true); return true },
    (e) => { loading = null; set(state.prep, `Could not read the prepared fights: ${reason(e)}`); return false }
  ))
}

async function change(update: (p: DmPrep) => DmPrep): Promise<void> {
  if (!(await load())) return
  const next = update(state.prep)
  set(next, state.error)
  try {
    await window.api.saveDmPrep(next)
    set(state.prep, '')
  } catch (e) {
    set(state.prep, `Not saved: ${reason(e)}`)
  }
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export function useDmPrep(): { prep: DmPrep; change: typeof change; error: string; loaded: boolean } {
  const now = useSyncExternalStore(subscribe, () => state)
  useEffect(() => { void load() }, [])
  return { ...now, change }
}
