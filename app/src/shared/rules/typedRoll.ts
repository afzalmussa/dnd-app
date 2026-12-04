// The players roll real dice; the app only takes the result they type in.

// A whole number from 1 to `sides`, else null.
export function typedRoll(value: number | null, sides: number): number | null {
  return value !== null && Number.isInteger(value) && value >= 1 && value <= sides ? value : null
}
