import { describe, expect, test } from "bun:test"
import { MAX_LIST_PATH_BYTES, MAX_TREE_PATH_BYTES, withinPathBytes } from "./fields"

describe("withinPathBytes", () => {
  test("has the bytes of the conventions", () => {
    expect([MAX_TREE_PATH_BYTES, MAX_LIST_PATH_BYTES]).toEqual([64 * 1024, 16 * 1024])
  })

  test("keeps the entries from the start whose paths fit together, as an answer writes them", () => {
    expect(withinPathBytes(["ab", "cd", "e"], 8)).toEqual(["ab", "cd"])
    expect(withinPathBytes(["ab", "cde", "f"], 8)).toEqual(["ab"])
    expect(withinPathBytes(["あ", "い"], 9)).toEqual(["あ"])
    expect(withinPathBytes(["\u0001", "\u0001"], 15)).toEqual(["\u0001"])
    expect(withinPathBytes(["abcde"], 6)).toEqual([])
    expect(withinPathBytes([], 4)).toEqual([])
  })

  test("takes the paths of entries, and bounds a list to 16 KiB unless told", () => {
    const entries = Array.from({ length: 20 }, (_, index) => ({ path: "x".repeat(1022), index }))
    expect(withinPathBytes(entries)).toEqual(entries.slice(0, 16))
  })
})
