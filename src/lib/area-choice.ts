// The host's AREA dropdown choice — the rule the create and edit listing forms
// share, kept pure so it can be unit-tested (see test/unit/area-choice.test.mjs).
//
// The area select lists the curated regions and ends with "Other", which opens a
// text box (the same pattern as the resort select — see resort-choice.ts). The
// typed name is sent in the SAME `region` field; the backend validates it with
// checkAreaName (src/lib/local/area-core.ts) and stores it in listings.region.
//
// DELIBERATELY free of runtime imports so `node --test` can load it directly.

/** Sentinel `<option>` value for "Other — type the area". Never sent as a region. */
export const OTHER_AREA = '__other_area__'

/** The region value to SUBMIT for a dropdown choice + the typed text. */
export function effectiveArea(choice: string, typed: string): string {
  return choice === OTHER_AREA ? typed.trim() : choice
}

/**
 * The dropdown state for a STORED region (the edit form). A region that is not
 * one of the curated values is a typed area — preselect "Other" with the text
 * filled in. The backend may have canonicalized its spelling; that is the text
 * shown. A stored curated spelling stays a curated choice.
 */
export function initialAreaChoice(
  stored: string | null | undefined,
  curated: readonly string[]
): { choice: string; typed: string } {
  const value = (stored ?? '').trim()
  if (!value) return { choice: '', typed: '' }
  if (curated.includes(value)) return { choice: value, typed: '' }
  return { choice: OTHER_AREA, typed: value }
}
