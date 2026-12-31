import { describe, expect, test } from "bun:test"
import { inZone } from "../core/zone.testing"
import { datedText } from "./lines"

describe("datedText", () => {
  const time = new Date("2026-12-31T18:04:03Z")

  test.each<[string, string]>([
    ["UTC", "2026-12-31 18:04:03"],
    ["Asia/Kolkata", "2026-12-31 23:34:03"],
    ["Asia/Tokyo", "2027-01-01 03:04:03"],
  ])("puts the time of %s above a text", (zone, said) => {
    expect(inZone(zone, () => datedText("one\ntwo\n", time))).toBe(`${said}\none\ntwo\n`)
  })

  test("leaves an empty text empty", () => {
    expect(datedText("", time)).toBe("")
  })
})
