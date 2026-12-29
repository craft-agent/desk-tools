import { describe, expect, test } from "bun:test"
import { inZone } from "../zone.testing"
import { isoTime } from "./view"

describe("isoTime", () => {
  test("gives the time by the machine's own clock, with how far that is from UTC", () => {
    const time = Date.UTC(2026, 0, 1, 20, 30, 5)
    expect(inZone("Asia/Kathmandu", () => isoTime(time))).toBe("2026-01-02T02:15:05.000+05:45")
    expect(inZone("America/St_Johns", () => isoTime(time))).toBe("2026-01-01T17:00:05.000-03:30")
    expect(inZone("UTC", () => isoTime(time))).toBe("2026-01-01T20:30:05.000+00:00")
    for (const zone of ["Asia/Kathmandu", "America/St_Johns"]) {
      expect(inZone(zone, () => Date.parse(isoTime(time)))).toBe(time)
    }
  })

  test("gives the nearest time a date holds, by UTC where the machine's clock has none", () => {
    const nearest = () => [isoTime(0), isoTime(1e300), isoTime(-Infinity)]
    expect(inZone("UTC", nearest)).toEqual([
      "1970-01-01T00:00:00.000+00:00",
      "+275760-09-13T00:00:00.000+00:00",
      "-271821-04-20T00:00:00.000+00:00",
    ])
    expect(inZone("Asia/Tokyo", () => isoTime(1e300))).toBe("+275760-09-13T00:00:00.000Z")
  })
})
