import { describe, expect, test } from "bun:test"
import { compareNames, isPlainName, nameKey } from "./names"

describe("compareNames", () => {
  test("orders by nameKey, then by spelling, both by code point", () => {
    const names = ["\u{1F600}", "acme", "Beta", "\uFF21", "ACME", "\u00e4", "z"]
    expect(names.sort(compareNames)).toEqual(["ACME", "acme", "Beta", "z", "\u00e4", "\uFF21", "\u{1F600}"])
  })
})

describe("isPlainName", () => {
  test("takes a name of one folder or file", () => {
    for (const name of ["Projects", "Home and Garden", ".trash", "...", "README.md", "a\\b", "a".repeat(255)]) {
      expect(isPlainName(name)).toBe(true)
    }
  })

  test("refuses a path, a dot name and what a person would not see", () => {
    for (const name of ["", ".", "..", "a/b", "/", " a", "a ", "\u3000a", "a\nb", "a\0b", "a\u007fb", "a\u009bb"]) {
      expect(isPlainName(name)).toBe(false)
    }
  })

  test("counts the longest name in bytes of UTF-8", () => {
    expect(isPlainName("é".repeat(127))).toBe(true)
    expect(isPlainName("é".repeat(128))).toBe(false)
    expect(isPlainName("a".repeat(256))).toBe(false)
  })

  test("refuses the folder of skills in any spelling that a volume folds to it", () => {
    expect(isPlainName(".agents")).toBe(false)
    expect(isPlainName(".Agents")).toBe(false)
    expect(isPlainName(".agent\u017f")).toBe(false)
  })

  test("refuses the folder of git's history, and takes what else git keeps", () => {
    expect([".git", ".GIT"].map(isPlainName)).toEqual([false, false])
    expect([".gitignore", ".github", "git"].map(isPlainName)).toEqual([true, true, true])
  })
})

describe("nameKey", () => {
  test("is one for two cases and two normalizations of a name", () => {
    expect(nameKey("ACME")).toBe(nameKey("acme"))
    expect(nameKey("Cafe\u0301")).toBe(nameKey("caf\u00e9"))
    expect(nameKey("Acme")).not.toBe(nameKey("Acme2"))
  })

  test("is one for the letters that folding by way of upper case joins", () => {
    expect(nameKey("Stra\u00dfe")).toBe(nameKey("STRASSE"))
    expect(nameKey("STRA\u1e9eE")).toBe(nameKey("strasse"))
    expect(nameKey("\u03c3")).toBe(nameKey("\u03c2"))
    expect(nameKey("a\u03c3")).toBe(nameKey("a\u03c2"))
    expect(nameKey("\u017f")).toBe(nameKey("S"))
  })

  test("passes over the characters that HFS+ passes over, and over no other", () => {
    const passedOver = [0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202e, 0x206a, 0x206f, 0xfeff]
    for (const point of passedOver) expect(nameKey(`.tra${String.fromCodePoint(point)}sh`)).toBe(".trash")
    for (const point of [0x20, 0xad, 0x200b, 0x2029, 0x202f, 0x2060, 0x2070, 0xfe0f]) {
      expect(nameKey(`.tra${String.fromCodePoint(point)}sh`)).not.toBe(".trash")
    }
    expect(nameKey("e\u200d\u0301")).toBe(nameKey("\u00e9"))
  })
})
