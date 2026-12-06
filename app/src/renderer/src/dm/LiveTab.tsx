// The live table: open it, see who joined, send things to a sheet and look after the party stash.
// The server and the files belong to the main process; this screen only asks and shows.

import { useEffect, useId, useRef, useState } from 'react'
import type { ItemInfo, LiveStatus } from '../../../shared/api'
import { CONDITIONS } from '../../../shared/coreRules'
import { LIMITS, type GiftContent, type ItemGift } from '../../../shared/live/protocol'
import { splitCoins } from '../../../shared/rules/partyLoot'
import type { Coins } from '../../../shared/schema/character'
import { NumberInput, Section } from '../common/Inputs'
import './liveMaps'
import { useDmPrep } from './prepStore'
import { sharedMap } from '../../../shared/rules/playerMap'

const DENOMINATIONS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const
const KINDS = { item: 'Item', coins: 'Coins', condition: 'Condition' }
type Kind = keyof typeof KINDS
type Run = (ask: () => Promise<LiveStatus | void>) => Promise<boolean>

const coinText = (c: Coins) => DENOMINATIONS.filter((k) => c[k] > 0).map((k) => `${c[k]} ${k}`).join(', ')
const itemText = (i: ItemGift) => `${i.name} ×${i.quantity}`
const giftText = (g: GiftContent) => (g.kind === 'item' ? itemText(g.item) : g.kind === 'coins' ? coinText(g.coins) : g.condition)

export function LiveTab() {
  const [status, setStatus] = useState<LiveStatus | null>(null)
  const [error, setError] = useState('')
  const [items, setItems] = useState<ItemInfo[]>([])
  const [conditions, setConditions] = useState<string[]>(CONDITIONS)

  useEffect(() => {
    const load = () => void window.api.liveStatus().then(setStatus).catch((e) => setError((e as Error).message))
    const off = window.api.onLiveStatus(setStatus)
    load()
    const timer = setInterval(load, 5000) // sheets arrive in the DM folder without the table hearing of it
    void window.api.listItems().then(setItems).catch(() => undefined)
    void window.api.listConditions().then((l) => { if (l.length) setConditions(l.map((c) => c.name)) }).catch(() => undefined)
    return () => { off(); clearInterval(timer) }
  }, [])

  const run: Run = async (ask) => {
    try {
      const next = await ask()
      setStatus(next ?? await window.api.liveStatus())
      setError('')
      return true
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      return false
    }
  }

  if (!status) return <p className="muted small" role="alert">{error || 'Loading…'}</p>
  return (
    <div className="live-table">
      {error && <p className="warning small live-error" role="alert">{error}</p>}
      <Table status={status} run={run} />
      <Send status={status} run={run} items={items} conditions={conditions} />
      <Gifts status={status} run={run} />
      <Stash status={status} run={run} items={items} />
    </div>
  )
}

function Table({ status, run }: { status: LiveStatus; run: Run }) {
  const [closing, setClosing] = useState(false)
  const shared = sharedMap(useDmPrep().prep)
  async function close() {
    if (status.party.some((p) => p.connected) && !confirm('Close the table? Everyone connected is dropped.')) return
    setClosing(true)
    try { await run(() => window.api.liveStop()) } finally { setClosing(false) }
  }
  return (
    <Section title="Table">
      <div className="play-controls">
        {status.open
          ? <button className="small danger" disabled={closing} onClick={() => void close()}>Close the table</button>
          : <button className="primary small" onClick={() => void run(() => window.api.liveStart())}>Open the table</button>}
        {!status.open && <span className="muted small">Closed: nobody can join.</span>}
      </div>
      {status.open && <>
        <div className="play-controls">
          <span>Code <strong className="live-code">{status.code.slice(0, 4)}-{status.code.slice(4)}</strong></span>
          <button className="small" onClick={() => void run(() => window.api.liveNewCode())}>New code</button>
        </div>
        <div className="small">Players type one of these addresses:{' '}
          {status.addresses.length ? status.addresses.map((a) => <code key={a} className="live-address">{a}</code>) : 'none found. Is this PC on a network?'}
        </div>
        {status.joinsClosed && <p className="warning small" role="alert">Joins closed after too many wrong codes. Press New code to let players join again.</p>}
      </>}
      {shared && <p className="muted small">Shared map: on</p>}
      <ul className="prepared-list live-party">
        {status.party.map((p) => (
          <li key={p.characterId}>
            <strong>{p.name}</strong>
            <span className="muted small">{p.connected ? `connected from ${p.address}` : 'not connected'}</span>
            {p.connected && <span className="actions"><button className="small danger" onClick={() => void run(() => window.api.liveKick(p.characterId))}>Disconnect</button></span>}
          </li>
        ))}
      </ul>
      {status.party.length === 0 && <p className="muted small">No character sheets in the DM folder yet. Players press Send to DM.</p>}
    </Section>
  )
}

function Send({ status, run, items, conditions }: { status: LiveStatus; run: Run; items: ItemInfo[]; conditions: string[] }) {
  const [to, setTo] = useState('')
  const who = status.party.find((p) => p.characterId === to)
  return (
    <Section title="Send to a sheet" className="live-send">
      <label>To<select aria-label="To" value={who ? to : ''} onChange={(e) => setTo(e.target.value)}>
        <option value="">Choose…</option>
        {status.party.map((p) => <option key={p.characterId} value={p.characterId}>{p.name}</option>)}
      </select></label>
      <GiftForm label="What to send" kinds={['item', 'coins', 'condition']} button="Send" ready={!!who} items={items} conditions={conditions}
        onSubmit={(content) => run(() => window.api.liveSend(to, content))} />
    </Section>
  )
}

// One item, some coins or a condition. Cleared only once the main process has taken it.
function GiftForm({ label, kinds, button, ready, items, conditions = [], onSubmit }: {
  label: string
  kinds: Kind[]
  button: string
  ready: boolean
  items: ItemInfo[]
  conditions?: string[]
  onSubmit: (content: GiftContent) => Promise<boolean>
}) {
  const blankItem = { name: '', quantity: 1 as number | null, weight: 0 as number | null, notes: '', itemId: null as string | null }
  const [kind, setKind] = useState<Kind>(kinds[0])
  const [item, setItem] = useState(blankItem)
  const [coins, setCoins] = useState<Partial<Record<keyof Coins, number | null>>>({})
  const [condition, setCondition] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false) // a second click or Enter before the first answer would send twice
  const [round, setRound] = useState(0) // remounts the number boxes when the form is cleared
  const listId = useId()
  const amounts = Object.fromEntries(DENOMINATIONS.map((k) => [k, coins[k] ?? 0])) as unknown as Coins
  const complete = kind === 'item' ? !!item.name.trim() : kind === 'coins' ? DENOMINATIONS.some((k) => amounts[k] !== 0) : !!condition

  function nameChanged(name: string) {
    const match = items.find((i) => i.name.toLowerCase() === name.trim().toLowerCase())
    setItem((old) => ({ ...old, name, itemId: match?.id ?? null, weight: match?.weight ?? old.weight }))
  }

  async function submit() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    try {
      await send()
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  async function send() {
    const content: GiftContent = kind === 'item' ? { kind, item: { ...item, name: item.name.trim(), quantity: item.quantity ?? 0, weight: item.weight ?? 0 } }
      : kind === 'coins' ? { kind, coins: amounts } : { kind, condition }
    if (!(await onSubmit(content))) return
    setItem(blankItem); setCoins({}); setCondition(''); setRound((n) => n + 1)
  }

  return (
    <form className="gift-form" onSubmit={(e) => { e.preventDefault(); if (ready && complete) void submit() }}>
      <label>{label}<select aria-label={label} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
        {kinds.map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}
      </select></label>
      <div className="play-controls" key={round}>
        {kind === 'item' && <>
          <label>Item name<input type="text" className="text-input" list={listId} maxLength={LIMITS.name} value={item.name} onChange={(e) => nameChanged(e.target.value)} /></label>
          <datalist id={listId}>{items.map((i) => <option key={i.id} value={i.name} />)}</datalist>
          <label>Quantity<NumberInput value={item.quantity} min={1} max={LIMITS.quantity} onChange={(quantity) => setItem((old) => ({ ...old, quantity }))} /></label>
          <label>Weight (lb)<NumberInput value={item.weight} min={0} max={LIMITS.weight} onChange={(weight) => setItem((old) => ({ ...old, weight }))} /></label>
          <label>Notes<input type="text" className="text-input" maxLength={LIMITS.text} value={item.notes} onChange={(e) => setItem((old) => ({ ...old, notes: e.target.value }))} /></label>
        </>}
        {kind === 'coins' && DENOMINATIONS.map((k) => (
          <label key={k}>{k.toUpperCase()}<NumberInput value={coins[k] ?? null} min={0} max={LIMITS.coins} onChange={(v) => setCoins((old) => ({ ...old, [k]: v }))} /></label>
        ))}
        {kind === 'condition' && <label>Condition<select value={condition} onChange={(e) => setCondition(e.target.value)}>
          <option value="">Choose…</option>
          {conditions.map((c) => <option key={c}>{c}</option>)}
        </select></label>}
      </div>
      <button type="submit" className="primary small" disabled={!ready || !complete || busy}>{button}</button>
    </form>
  )
}

function Gifts({ status, run }: { status: LiveStatus; run: Run }) {
  function forget(id: string) {
    if (confirm('Forget this gift? It is thrown away for good: an item taken from the stash or a share of split coins does not go back to the stash.')) {
      void run(() => window.api.liveForget(id))
    }
  }
  return (
    <Section title="Gifts" className="live-gifts">
      {status.gifts.length === 0 && <p className="muted small">Nothing sent yet.</p>}
      <ul className="prepared-list">
        {[...status.gifts].reverse().map((g) => {
          const who = status.party.find((p) => p.characterId === g.characterId)
          return (
            <li key={g.id}>
              <strong>{who?.name ?? 'A sheet no longer in the DM folder'}</strong>
              <span>{giftText(g)}</span>
              <span className="muted small">{g.from === 'claim' && 'taken from the stash · '}{g.status === 'pending' ? 'waiting' : 'delivered'}</span>
              {g.status === 'pending' && !who?.connected && <span className="actions"><button className="small danger" onClick={() => forget(g.id)}>Forget</button></span>}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

function Stash({ status, run, items }: { status: LiveStatus; run: Run; items: ItemInfo[] }) {
  const [picked, setPicked] = useState<Record<string, boolean>>({}) // unticked or ticked by hand; the rest follow who is connected
  const { coins } = status.stash
  const sharers = status.party.filter((p) => picked[p.characterId] ?? p.connected).map((p) => p.characterId)
  const share = coinText(splitCoins(coins, sharers.length).share)
  return (
    <Section title="Party stash" className="live-stash">
      <ul className="prepared-list">
        {status.stash.items.map((i) => (
          <li key={i.id}>
            <strong>{itemText(i)}</strong>
            <span className="muted small">{[i.weight ? `${i.weight} lb` : '', i.notes].filter(Boolean).join(' · ')}</span>
            <span className="actions"><button className="small danger" onClick={() => { if (confirm(`Remove "${i.name}" from the stash?`)) void run(() => window.api.liveStashRemove(i.id)) }}>Remove</button></span>
          </li>
        ))}
      </ul>
      {status.stash.items.length === 0 && <p className="muted small">No items in the stash.</p>}
      <p>Coins: <strong className="live-coins">{coinText(coins) || 'none'}</strong></p>
      <GiftForm label="What to add" kinds={['item', 'coins']} button="Add to stash" ready items={items}
        onSubmit={(c) => run(() => window.api.liveStashAdd(c.kind === 'item' ? { item: c.item } : { coins: (c as { coins: Coins }).coins }))} />
      <div className="play-controls">
        <span className="small">Split coins between:</span>
        {status.party.map((p) => (
          <label key={p.characterId} className="checkbox">
            <input type="checkbox" checked={sharers.includes(p.characterId)} onChange={(e) => setPicked({ ...picked, [p.characterId]: e.target.checked })} /> {p.name}
          </label>
        ))}
        <button className="small" disabled={!share} onClick={() => void run(() => window.api.liveSplit(sharers))}>Split coins</button>
        <span className="muted small">{share ? `${share} each; the rest stays` : sharers.length && coinText(coins) ? 'Too few coins to split' : ''}</span>
      </div>
    </Section>
  )
}
