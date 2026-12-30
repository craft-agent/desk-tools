import type { z } from "zod"

/**
 * The issues without those that follow from a value of the wrong type. Zod
 * holds the limit of a list against whatever has a length, so that a text in
 * its place would be told a second time, by its characters.
 */
export function withoutSecondFaults(issues: readonly z.core.$ZodIssue[]): z.core.$ZodIssue[] {
  const at = ({ path }: z.core.$ZodIssue) => JSON.stringify(path)
  const mistyped = new Set(issues.filter(({ code }) => code === "invalid_type").map(at))
  return issues.filter((issue) => issue.code === "invalid_type" || !mistyped.has(at(issue)))
}
