// The text of a box that saves itself: when typing stops, and at once on leaving the box,
// the entry, the screen or the app, so nothing typed is lost.

import { useEffect, useRef, useState, type ChangeEvent } from 'react'

export function useDraft(initial: string, save: (text: string) => void) {
  const [value, setValue] = useState(initial)
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  function flush() {
    clearTimeout(timer.current)
    if (pending.current === null) return
    save(pending.current)
    pending.current = null
  }
  const latest = useRef(flush)
  latest.current = flush
  useEffect(() => {
    const leave = () => latest.current()
    window.addEventListener('beforeunload', leave)
    return () => { window.removeEventListener('beforeunload', leave); leave() }
  }, [])
  function onChange(e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    setValue(e.target.value)
    pending.current = e.target.value
    clearTimeout(timer.current)
    timer.current = setTimeout(() => latest.current(), 500)
  }
  return { value, onChange, onBlur: flush }
}
