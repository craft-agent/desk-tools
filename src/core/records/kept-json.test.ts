import { describe, expect, test } from "bun:test"
import { keptJson } from "./kept-json"

const rewritten = (text: string) => {
  const { value, write } = keptJson(text)
  return write(value)
}

describe("JSON that is written again", () => {
  test.each([
    '{"version":1,"ticket":12345678901234567890}',
    '{"a":1.0,"b":-0,"c":1e400,"d":2.50E-3,"e":[0.1,-7]}',
    '{"version":1,"2024":"a year","10":{"z":1,"0":2}}',
    '{"__proto__":{"a":1},"constructor":2}',
    '{"a":"1.0","2":"3","b":["4","5: 6"],"c":"\\"7\\": 8","d":"\\\\"}',
    '{"a":true,"b":false,"c":null,"d":{},"e":[],"f":""}',
  ])("keeps every number and the place of every key: %s", (text) => {
    expect(rewritten(text)).toBe(text)
  })

  test("is written with the indent that is asked for, whatever stood between the parts", () => {
    const { value, write } = keptJson('\t{ "b" :  2 ,\r\n "1" : [ 1.0 ] }\n')
    expect(write(value, 2)).toBe('{\n  "b": 2,\n  "1": [\n    1.0\n  ]\n}')
  })

  test("leaves the names that are known to be read as they are", () => {
    const { value } = keptJson('{"names":["AGS","2024"],"status":"ended"}')
    expect(value).toEqual({ names: ["AGS", "2024"], status: "ended" })
  })
})
