import { describe, expect, test } from "bun:test"
import { inZone } from "../zone.testing"
import { draftFolderName, localDay, proposedJobName, readDraftName } from "./name"

describe("the names a new draft gets", () => {
  test("proposes what the letters and digits of a text make, or nothing", () => {
    expect(proposedJobName("  Site Launch: v2!  ")).toBe("site-launch-v2")
    expect(proposedJobName("企画 --- ")).toBeUndefined()
    expect(proposedJobName(`${"a".repeat(59)} b`)).toBe("a".repeat(59))
  })

  test("is for the day of the machine's own calendar, not that of UTC", () => {
    expect(inZone("Pacific/Kiritimati", () => localDay(new Date("2026-01-01T20:00:00Z")))).toBe("2026-01-02")
    expect(inZone("Pacific/Pago_Pago", () => localDay(new Date("2026-01-02T05:00:00Z")))).toBe("2026-01-01")
    expect(draftFolderName("2026-01-02", "site-launch")).toBe("20260102-site-launch")
    expect(readDraftName(draftFolderName("2026-01-02", "site-launch"))).toEqual({
      started: "2026-01-02",
      job: "site-launch",
    })
  })
})

describe("readDraftName", () => {
  test("gives the day and the job", () => {
    expect(readDraftName("20260401-site-launch")).toEqual({ started: "2026-04-01", job: "site-launch" })
    expect(readDraftName("20240229-2")).toEqual({ started: "2024-02-29", job: "2" })
    expect(readDraftName(`20261231-${"a".repeat(60)}`)?.job).toHaveLength(60)
  })

  test("takes no day that the calendar does not have", () => {
    for (const day of ["20260229", "20260230", "20260431", "20261301", "20260001", "20260400", "20260132"]) {
      expect(readDraftName(`${day}-job`)).toBeUndefined()
    }
  })

  test("takes no other form", () => {
    for (const name of [
      "",
      "notes",
      "20260401",
      "20260401-",
      "2026-04-01-job",
      "2026401-job",
      "20260401_job",
      "20260401-Job",
      "20260401-job_two",
      "20260401-job--two",
      "20260401--job",
      "20260401-job-",
      "20260401-job.md",
      "20260401-job two",
      "20260401-仕事",
      "20260401-job\n",
      " 20260401-job",
      `20261231-${"a".repeat(61)}`,
    ]) {
      expect(readDraftName(name)).toBeUndefined()
    }
  })
})
