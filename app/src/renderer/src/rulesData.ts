// The imported book data the level-up wizard, the Spells tab and the sheet check all read.

import { useEffect, useState } from 'react'
import type { ClassData, RulesData, SubclassData } from '../../shared/rules/levelUp'

export function useRulesData(): { data: RulesData | null; error: string } {
  const [data, setData] = useState<RulesData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    Promise.all([window.api.getClassData(), window.api.listFeats(), window.api.listSpells(), window.api.listItems()])
      .then(([classData, feats, spells, items]) => {
        setData({
          multiclass: classData.multiclass as RulesData['multiclass'],
          classes: classData.classes as ClassData[],
          subclasses: classData.subclasses as SubclassData[],
          feats: feats.filter((f) => !f.supersededBy),
          spells,
          weapons: items.filter((i) => i.category === 'weapon')
        })
      })
      .catch(() => setError('Could not read the book data.'))
  }, [])
  return { data, error }
}
