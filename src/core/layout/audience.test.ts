import { describe, expect, test } from "bun:test"
import { AUDIENCES, reachesWider, type Audience } from "./audience"

const WIDER: readonly `${Audience} ${Audience}`[] = [
  "shared public",
  "shared shared",
  "private public",
  "private shared",
  "restricted public",
  "restricted shared",
  "restricted private",
  "restricted restricted",
]

const pairs = AUDIENCES.flatMap((from) => AUDIENCES.map((to) => [from, to] as const))

describe("who sees what moves", () => {
  test.each(pairs)("from a %s place to a %s one", (from, to) => {
    expect(reachesWider({ audience: from, id: "1:1" }, { audience: to, id: "1:2" })).toBe(
      WIDER.includes(`${from} ${to}`),
    )
  })

  test.each(pairs)("is nobody new within one folder, listed as %s and as %s", (from, to) => {
    expect(reachesWider({ audience: from, id: "1:1" }, { audience: to, id: "1:1" })).toBe(false)
  })

  test("takes two places without an id for two places", () => {
    expect(reachesWider({ audience: "shared" }, { audience: "shared" })).toBe(true)
  })
})
