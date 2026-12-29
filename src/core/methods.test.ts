import { describe, expect, test } from "bun:test"
import { checkMethod, type MethodRule } from "./methods"

const RULES: Record<"list" | "view", MethodRule> = {
  list: { takes: ["sort", "limit"], needs: [] },
  view: { takes: ["depth"], needs: ["path"] },
}

const refused = (message: string) => expect.objectContaining({ code: "invalid_argument", message })

describe("checkMethod", () => {
  test("takes the arguments of the method, and those given as undefined for none", () => {
    expect(() => checkMethod({ method: "list", sort: "name", limit: 0, path: undefined }, RULES)).not.toThrow()
    expect(() => checkMethod({ method: "view", path: "", depth: undefined }, RULES)).not.toThrow()
  })

  test("refuses an argument that the method does not take, false and zero included", () => {
    for (const value of ["a", "", 0, false]) {
      expect(() => checkMethod({ method: "list", path: value }, RULES)).toThrow(refused('Method list takes no "path".'))
    }
  })

  test("refuses a needed argument that is missing", () => {
    for (const args of [{ method: "view" as const }, { method: "view" as const, path: undefined, depth: 2 }]) {
      expect(() => checkMethod(args, RULES)).toThrow(refused('Method view needs "path".'))
    }
  })
})
