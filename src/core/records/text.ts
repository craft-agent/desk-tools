import { z } from "zod"

const MAX_NAME_CHARACTERS = 100

/** A control character or one of the two separators that break a line without being one. */
const LINE_BREAK_OR_CONTROL = /[\p{Cc}\u2028\u2029]/u

/** Whether a text is longer than a number of code points. */
export function isLonger(value: string, characters: number): boolean {
  return [...value].length > characters
}

export function textFault(value: string, max: number): string | undefined {
  if (value === "") return "It is empty"
  if (LINE_BREAK_OR_CONTROL.test(value)) return "It has a line break or another control character"
  if (value !== value.trim()) return "It has a space at either end"
  return isLonger(value, max) ? `It has more than ${max} characters` : undefined
}

export function checkedText(fault: (value: string) => string | undefined) {
  return z.string().superRefine((value, context) => {
    const message = fault(value)
    if (message !== undefined) context.addIssue({ code: "custom", message })
  })
}

export const nameSchema = checkedText((value) => textFault(value, MAX_NAME_CHARACTERS))
