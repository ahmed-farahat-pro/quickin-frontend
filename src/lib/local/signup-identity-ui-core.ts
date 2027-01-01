// Signup identity on the web — the client half of quickin-backend's
// `signup-identity-core.ts`.
//
// Every account created from 2026-11-13 on gives a phone number and an identity
// document when it signs up (email signup: inside the form, before the OTP; a
// first Google sign-in: on the blocking /complete-account page). The backend owns
// the rule; every auth response and GET /api/auth/me carry its outcome as four
// fields, and this module is the one place the web reads them:
//   - `identity_complete: false` → hold the user on /complete-account;
//   - `verification_status: 'rejected'` (with `identity_required`) → show the
//     reason and a re-upload link, and expect bookings to be refused;
//   - a booking refused with `403 { code }` → switch on the code, never the text.
//
// It also mirrors the backend's document-number rule (id-change-core
// `normalizeDocumentNumber`) so the form can say what is wrong in the user's own
// language before the request goes out. The server still decides.
//
// No runtime imports, so `node --test` can import this file directly — see
// README → Testing.

/** Where an account that still owes its phone + ID is held. */
export const COMPLETE_ACCOUNT_PATH = '/complete-account'

/** Where a rejected document is replaced (POST /api/local/verification). */
export const ID_REUPLOAD_PATH = '/verify-id'

/** Same bound as quickin-backend id-change-core. Any format from any country is
 *  accepted; the reviewer reads the number against the photo. */
export const MAX_DOCUMENT_NUMBER_CHARS = 64

/**
 * Budget for ONE compressed ID photo, in data-URL characters. Two of them ride in
 * the signup body with the text fields, and Vercel refuses a body over ~4.5 MB
 * before the route runs — so each photo gets well under half of that. The
 * server's own per-photo cap (3.5 MB) is looser; this is the one that bites.
 */
export const MAX_SIGNUP_ID_PHOTO_CHARS = 1_900_000

export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected'

/** The identity fields every auth response's user object and /api/auth/me carry. */
export interface IdentityState {
  identity_required: boolean
  identity_complete: boolean
  verification_status: VerificationStatus
  verification_note: string | null
}

function status(v: unknown): VerificationStatus {
  const s = String(v ?? '').trim()
  return s === 'pending' || s === 'verified' || s === 'rejected' ? s : 'unverified'
}

/**
 * Read the identity fields off a user object. Absent fields mean an older backend
 * or an account that predates the requirement — both read as "nothing owed", so a
 * missing field can never lock anyone out.
 */
export function readIdentityState(user: unknown): IdentityState {
  const u = (user && typeof user === 'object' ? user : {}) as Record<string, unknown>
  const s = status(u.verification_status)
  const note = typeof u.verification_note === 'string' ? u.verification_note.trim() : ''
  return {
    identity_required: u.identity_required === true,
    identity_complete: u.identity_complete !== false,
    verification_status: s,
    verification_note: s === 'rejected' ? note || null : null,
  }
}

/** True only when the backend says this account still owes its phone + ID. */
export function needsAccountCompletion(user: unknown): boolean {
  if (!user || typeof user !== 'object') return false
  return (user as Record<string, unknown>).identity_complete === false
}

/** True when a rejected document must be replaced before the next booking. */
export function isIdentityRejected(user: unknown): boolean {
  const s = readIdentityState(user)
  // Since 2026-12-02 a rejected ID blocks booking for every account, not only
  // post-cutover ones (profile-completion-core on the backend).
  return s.verification_status === 'rejected'
}

/**
 * True while a new account waits for an admin to accept it (quickin-backend
 * account-approval-core): it may browse, not book. An absent field — an older
 * backend — reads as approved.
 */
export function isApprovalPending(user: unknown): boolean {
  if (!user || typeof user !== 'object') return false
  return (user as Record<string, unknown>).approval_status === 'pending'
}

/**
 * Whether the /verify-id upload asks for a selfie. Accounts created under the
 * signup identity rule gave front + back only at signup, so re-uploading a
 * rejected ID asks for the same — never a selfie they were not asked for before
 * (iOS and Android agree). While the user is still loading (`undefined`) the
 * selfie is not asked for, so the field never flashes in and out.
 */
export function selfieRequiredForIdUpload(user: unknown): boolean {
  if (user === undefined) return false
  return !readIdentityState(user).identity_required
}

// ---- Profile completion (every account, 2026-12-02) -------------------------
// quickin-backend `profile-completion-core.ts`: whenever an account was created,
// it must have a full name, phone, an ID on file and — approved hosts only — a
// payout destination. /api/auth/me carries `profile_complete` + `profile_missing`.
// An incomplete profile is held on /complete-profile (only the missing fields),
// with a way out to its existing bookings; the API refuses booking, listing
// create/republish, comments and host applications with `403 { code:
// 'profile_incomplete', missing }` regardless.

/** Where an account that owes mandatory profile information is held. */
export const COMPLETE_PROFILE_PATH = '/complete-profile'

export type ProfileField = 'full_name' | 'phone' | 'id_document' | 'payout'
export const PROFILE_FIELDS: readonly ProfileField[] = ['full_name', 'phone', 'id_document', 'payout']

/** True only when the backend says this account's profile is incomplete. Absent
 *  (an older backend) reads as complete, so a missing field never locks anyone out. */
export function needsProfileCompletion(user: unknown): boolean {
  if (!user || typeof user !== 'object') return false
  return (user as Record<string, unknown>).profile_complete === false
}

/** The missing fields, in form order, keeping only the ones this client knows. */
export function profileMissing(user: unknown): ProfileField[] {
  if (!user || typeof user !== 'object') return []
  const raw = (user as Record<string, unknown>).profile_missing
  const list = Array.isArray(raw) ? raw : []
  return PROFILE_FIELDS.filter((f) => list.includes(f))
}

/** Where the gate holds this user, or null when nothing is owed. The Google
 *  "Complete your account" flow (role + identity) wins over the profile one. */
export function completionPath(user: unknown): string | null {
  if (needsAccountCompletion(user)) return COMPLETE_ACCOUNT_PATH
  if (needsProfileCompletion(user)) return COMPLETE_PROFILE_PATH
  return null
}

/** Was this response the profile-completion refusal? Switches on `code` only. */
export function isProfileIncompleteResponse(httpStatus: number, body: unknown): boolean {
  return httpStatus === 403 && !!body && typeof body === 'object'
    && (body as Record<string, unknown>).code === 'profile_incomplete'
}

/** Pages an incomplete PROFILE may still open so work already in flight keeps
 *  running: its trips, paying for them, and the host dashboard's reservations
 *  (exact `/host` — /host/new and /host/apply stay gated). */
const PROFILE_GATE_EXTRA_PREFIXES = ['/reservations', '/pay', '/stay']
const PROFILE_GATE_EXTRA_EXACT = ['/host']

export function isProfileGateExempt(pathname: string, locales: readonly string[]): boolean {
  if (isIdentityGateExempt(pathname, locales)) return true
  const path = stripLocale(pathname || '/', locales)
  if (path === COMPLETE_PROFILE_PATH || path.startsWith(`${COMPLETE_PROFILE_PATH}/`)) return true
  if (PROFILE_GATE_EXTRA_EXACT.includes(path)) return true
  return PROFILE_GATE_EXTRA_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))
}

/** Where to send someone who has just signed in or signed up. */
export function postAuthPath(user: unknown, fallback = '/explore'): string {
  return completionPath(user) ?? fallback
}

/** Pages an account that owes its identity may still open: the completion page
 *  itself, the auth pages (to switch account), the legal pages it agrees to, the
 *  staff console (a separate session) and the help/contact page. */
const GATE_EXEMPT = [
  COMPLETE_ACCOUNT_PATH,
  '/login',
  '/signup',
  '/auth',
  '/terms',
  '/privacy',
  '/contact',
  '/delete-account',
  '/account/delete',
  '/ops',
]

/** Drop a leading `/en`-style segment, given the real locale list. */
function stripLocale(pathname: string, locales: readonly string[]): string {
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 0) return '/'
  if (!locales.includes(segments[0])) return pathname
  const rest = segments.slice(1).join('/')
  return rest ? `/${rest}` : '/'
}

/** True for a page the completion gate must NOT redirect away from. */
export function isIdentityGateExempt(pathname: string, locales: readonly string[]): boolean {
  const path = stripLocale(pathname || '/', locales)
  return GATE_EXEMPT.some((p) => path === p || path.startsWith(`${p}/`))
}

/** Why a document number was refused — each code has a localized message. */
export type DocumentNumberProblem =
  | 'required'
  | 'documentLength'

/** Upper-cased, Arabic-Indic digits folded, spaces and dashes removed — what the
 *  server stores. */
export function canonicalDocumentNumber(v: unknown): string {
  return String(v ?? '')
    .replace(/[٠-٩۰-۹]/g, (d) => String((d.codePointAt(0) as number) & 0xf))
    .toUpperCase()
    .replace(/[\s-]+/g, '')
}

/** The same rule as the backend's `normalizeDocumentNumber`, as a problem code. */
export function checkDocumentNumber(v: unknown): DocumentNumberProblem | null {
  const raw = canonicalDocumentNumber(v)
  if (!raw) return 'required'
  return raw.length > MAX_DOCUMENT_NUMBER_CHARS ? 'documentLength' : null
}

/** The identity request-body fields the server can name in a 400's `fields`. */
export const IDENTITY_FIELDS = ['phone', 'doc_type', 'id_number', 'id_front', 'id_back'] as const
export type IdentityField = (typeof IDENTITY_FIELDS)[number]

/** Server message for a phone already on another account (signup-identity-core). */
export const PHONE_TAKEN_MESSAGE = 'This phone number is already used by another account'

/** Pick the identity entries out of a 400's `fields` map. */
export function identityFieldErrors(fields: unknown): Partial<Record<IdentityField, string>> {
  const out: Partial<Record<IdentityField, string>> = {}
  if (!fields || typeof fields !== 'object') return out
  const f = fields as Record<string, unknown>
  for (const key of IDENTITY_FIELDS) {
    if (typeof f[key] === 'string' && f[key]) out[key] = f[key] as string
  }
  return out
}

export type BookingIdentityBlock =
  | { kind: 'incomplete' }
  | { kind: 'profile' }
  | { kind: 'pending' }
  | { kind: 'rejected'; message: string }

/**
 * Was this booking response an identity refusal? Switches on `code` only — the
 * message is shown (it carries the rejection reason) but never parsed.
 */
export function bookingIdentityBlock(httpStatus: number, body: unknown): BookingIdentityBlock | null {
  if (httpStatus !== 403 || !body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (b.code === 'identity_incomplete') return { kind: 'incomplete' }
  if (b.code === 'profile_incomplete') return { kind: 'profile' }
  if (b.code === 'account_pending') return { kind: 'pending' }
  if (b.code === 'identity_rejected') {
    return { kind: 'rejected', message: typeof b.error === 'string' ? b.error : '' }
  }
  return null
}
