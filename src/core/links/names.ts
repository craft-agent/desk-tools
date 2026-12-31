import { randomBytes } from "node:crypto"

/** The private name that a link is renamed to before it is removed. */
const ASIDE_NAME = /^\.unlinking-[0-9a-f]{12}$/

export function asideName(): string {
  return `.unlinking-${randomBytes(6).toString("hex")}`
}

export function isAsideName(name: string): boolean {
  return ASIDE_NAME.test(name)
}
