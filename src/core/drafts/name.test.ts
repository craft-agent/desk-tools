import { describe, expect, test } from "bun:test"
import { readDraftName } from "./name"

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
