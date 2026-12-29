import { describe, expect, test } from "bun:test"
import { repeatedKeys } from "./same-keys"

describe("repeatedKeys", () => {
  test("finds a key given twice at the top", () => {
    expect(repeatedKeys('{"root": "a", "root": "b"}')).toEqual([["root"]])
  })

  test("finds one in an area, in a project and in nested objects of arrays", () => {
    const text = `{ "areas": [
      { "name": "Projects", "audience": "private", "audience": "public" },
      { "name": "Home", "projects": [{ "name": "Garden" }, { "name": "Acme", "name": "Acme" }] }
    ], "x": [[1, { "a": [true, null] }, [{ "b": 1, "b": 2 }]]] }`
    expect(repeatedKeys(text)).toEqual([
      ["areas", 0, "audience"],
      ["areas", 1, "projects", 1, "name"],
      ["x", 0, 2, 0, "b"],
    ])
  })

  test("takes two spellings of one key for one", () => {
    expect(repeatedKeys('{"a": 1, "\\u0061": 2}')).toEqual([["a"]])
    expect(repeatedKeys('{"a\\/b": 1, "a/b": 2}')).toEqual([["a/b"]])
  })

  test("gives a key once however often it comes back", () => {
    expect(repeatedKeys('{"a": 1, "a": {"a": 1}, "a": 3}')).toEqual([["a"]])
  })

  test("takes equal keys of different objects for different ones", () => {
    expect(repeatedKeys('[{"a": {"a": {}}}, {"a": 1}, {"b": {"a": 1}, "a": 2}]')).toEqual([])
    expect(repeatedKeys('{"a": "a", "b": ["a", "a"]}')).toEqual([])
  })

  test("reads past a string that holds quotes, braces and backslashes", () => {
    const value = JSON.stringify('"}]{[,:"a":\\')
    const text = `{"a": ${value}, "b": "\\\\", "c": "x\\"y", "a": [${value}], ${value}: 1, ${value}: 2}`
    expect(JSON.parse(text)).toBeDefined()
    expect(repeatedKeys(text)).toEqual([["a"], [JSON.parse(value)]])
  })

  test("takes any value and a text nested deeper than the stack would go", () => {
    for (const text of ["1", '"a"', "null", "[]", "{}"]) expect(repeatedKeys(text)).toEqual([])
    const depth = 100_000
    const text = `${"[".repeat(depth)}{"a":1,"a":2}${"]".repeat(depth)}`
    expect(repeatedKeys(text)).toEqual([[...Array<number>(depth).fill(0), "a"]])
  })
})
