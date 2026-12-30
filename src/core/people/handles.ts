/** An address whose number has the country's in front and is written without the `+`. */
const WITHOUT_PLUS = "wa.me/"

const NUMBER_ADDRESSES = ["tel:", WITHOUT_PLUS, "signal.me/#p/"]

/** The addresses that are taken off the handle of a service, as the table of `docs/people.md` has them. */
export const SERVICE_ADDRESSES: ReadonlyMap<string, readonly string[]> = new Map([
  ["github", ["github.com/"]],
  ["gitlab", ["gitlab.com/"]],
  ["x", ["x.com/", "twitter.com/"]],
  ["telegram", ["t.me/", "telegram.me/"]],
  ["instagram", ["instagram.com/"]],
  ["linkedin", ["linkedin.com/in/"]],
  ["bluesky", ["bsky.app/profile/"]],
  ["email", ["mailto:"]],
  ["phone", NUMBER_ADDRESSES],
  ["whatsapp", NUMBER_ADDRESSES],
  ["signal", NUMBER_ADDRESSES],
])

/** The services whose handles are compared by their digits where they are a number. */
export const NUMBER_SERVICES: ReadonlySet<string> = new Set(["phone", "whatsapp", "signal"])

const WEB_PREFIX = /^(https?:\/\/)?(www\.)?/

const AFTER_HANDLE = /[/?#]/

const TRAILING_SLASHES = /\/+$/

const NUMBER_SEPARATORS = /[\s.\-\u2010\u2011()[\]]/g

const NUMBER = /^\+?[0-9]+$/

/** The id of a chat on WhatsApp, which holds the number with the country's, also with the number of a device. */
const CHAT_ID = /^([0-9]+)(:[0-9]+)?@s\.whatsapp\.net$/

/** What stands between a known address and what can follow the handle, `undefined` where no address is in front. */
function handleInAddress(value: string, addresses: readonly string[]): string | undefined {
  const rest = value.replace(WEB_PREFIX, "")
  const address = addresses.find((candidate) => rest.startsWith(candidate))
  if (address === undefined) return undefined
  const handle = rest.slice(address.length).split(AFTER_HANDLE)[0]!
  return address === WITHOUT_PLUS ? handle.replace(/^(?=[0-9])/, "+") : handle
}

/** A number by its digits, the `00` in front of a country's as `+`; `undefined` for what is no number. */
function numberKey(value: string): string | undefined {
  const digits = value.replace(CHAT_ID, "+$1").replace(NUMBER_SEPARATORS, "")
  if (!NUMBER.test(digits)) return undefined
  return digits.startsWith("00") ? `+${digits.slice(2)}` : digits
}

/** The form of a service's name that a call gives, however it is written. */
export function serviceKey(service: string): string {
  return service.trim().toLowerCase()
}

/**
 * Whether a query for a service is a number, which is then looked for on every
 * service that goes by numbers.
 */
export function isNumberOn(service: string, query: string): boolean {
  return NUMBER_SERVICES.has(service) && NUMBER.test(handleKey(service, query))
}

/**
 * What a handle of a service is compared by, empty where nothing of it is left.
 * The handle of a service that has no known address stays as it stands, but for
 * its case and an `@` in front.
 */
export function handleKey(service: string, handle: string): string {
  const lower = handle.trim().toLowerCase()
  const addresses = SERVICE_ADDRESSES.get(service)
  const bare =
    addresses === undefined ? lower : (handleInAddress(lower, addresses) ?? lower.replace(TRAILING_SLASHES, ""))
  const plain = bare.replace(/^@/, "")
  return (NUMBER_SERVICES.has(service) ? numberKey(plain) : undefined) ?? plain
}

/** What tells one handle of a service from another, also one of which nothing is left to compare. */
export function handleIdentity(service: string, handle: string): string {
  return handleKey(service, handle) || handle
}
