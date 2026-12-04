// The toolbar search (Ctrl+K): spells, items, feats, features, conditions and, where the build ships them, monsters.

import { useEffect, useMemo, useState } from 'react'
import { searchDocs, searchIndex, type SearchDoc } from '../../shared/rules/search'

async function loadIndex(): Promise<SearchDoc[]> {
  const [spells, items, feats, classes, subclasses, monsters, conditions] = await Promise.all([
    ...(['spell', 'item', 'feat', 'class', 'subclass', 'monster'] as const).map((kind) => window.api.listContent(kind)),
    window.api.listConditions()
  ])
  return searchIndex({ spells, items, feats, classes, subclasses, monsters, conditions })
}

export function SearchDialog(props: { onClose: () => void }) {
  const [docs, setDocs] = useState<SearchDoc[] | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<SearchDoc | null>(null)
  useEffect(() => { loadIndex().then(setDocs).catch(() => setError('Could not read the book data.')) }, [])
  const results = useMemo(() => searchDocs(docs ?? [], query), [docs, query])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) props.onClose() }}>
      <div className="modal levelup search" role="dialog" aria-label="Search">
        <header>
          <input
            type="search"
            className="text-input"
            aria-label="Search the rules"
            placeholder="Spell, item, feat, feature, condition…"
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setOpen(null) }}
          />
          <button onClick={props.onClose}>Close</button>
        </header>
        {error && <p className="warning">{error}</p>}
        {!docs && !error && <p className="muted">Reading the books…</p>}
        <div className="search-body">
          <ul className="search-results">
            {results.map((d, i) => (
              <li key={`${d.id}-${i}`}>
                <button className={d === open ? 'active' : ''} onClick={() => setOpen(d)}>
                  <strong>{d.name}</strong>
                  <span className="muted small">{[d.kind, d.detail].filter(Boolean).join(' · ')}</span>
                </button>
              </li>
            ))}
            {docs && query.trim().length >= 2 && results.length === 0 && <li className="muted">Nothing found.</li>}
          </ul>
          <article className="search-open">
            {open ? (
              <>
                <h3>{open.name}</h3>
                <div className="muted small">{[open.kind, open.detail].filter(Boolean).join(' · ')}</div>
                <p className="search-text">{open.text || 'The books give no text for this entry.'}</p>
              </>
            ) : (
              <p className="muted">Type at least two letters, then pick a result.</p>
            )}
          </article>
        </div>
      </div>
    </div>
  )
}
