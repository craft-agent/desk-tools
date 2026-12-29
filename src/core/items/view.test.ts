import { describe, expect, test } from "bun:test"
import { isoTime } from "./view"

describe("isoTime", () => {
  test("gives the nearest time a date holds", () => {
    expect(isoTime(0)).toBe("1970-01-01T00:00:00.000Z")
    expect(isoTime(1e300)).toBe("+275760-09-13T00:00:00.000Z")
    expect(isoTime(-Infinity)).toBe("-271821-04-20T00:00:00.000Z")
  })
})
