// The imported book data the level-up wizard, the Spells tab and the sheet check all read.

import { useEffect, useState } from 'react'
import type { ConditionInfo } from '../../shared/api'
import type { ClassData, RulesData, SubclassData } from '../../shared/rules/levelUp'

let conditions: Promise<ConditionInfo[]> | null = null // the book text does not change while the app runs

// The rules text for a condition name, for hover text; undefined for anything else.
export function useConditionText(): (name: string) => string | undefined {
  const [list, setList] = useState<ConditionInfo[]>([])
  useEffect(() => {
    conditions ??= window.api.listConditions()
    conditions.then(setList).catch(() => { conditions = null })
  }, [])
  return (name) => list.find((c) => c.name.toLowerCase() === name.trim().toLowerCase())?.text
}

export function useRulesData(): { data: RulesData | null; error: string } {
  const [data, setData] = useState<RulesData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    Promise.all([window.api.getClassData(), window.api.listFeats(), window.api.listSpells(), window.api.listItems(), window.api.listSpecies()])
      .then(([classData, feats, spells, items, species]) => {
        setData({
          multiclass: classData.multiclass as RulesData['multiclass'],
          classes: classData.classes as ClassData[],
          subclasses: classData.subclasses as SubclassData[],
          feats: feats.filter((f) => !f.supersededBy),
          spells,
          weapons: items.filter((i) => i.category === 'weapon'),
          species
        })
      })
      .catch(() => setError('Could not read the book data.'))
  }, [])
  return { data, error }
}
