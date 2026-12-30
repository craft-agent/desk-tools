import { describe, expect, test } from "bun:test"
import { MAX_TEXT_LENGTH } from "../describe"
import type { CallDescription } from "../tool"
import { asMessage, itemList, itemsPin, promptUnits, requireReadable, sizeText } from "./prompt"

describe("sizeText", () => {
  test.each([
    [0, "0 B"],
    [512, "512 B"],
    [999, "999 B"],
    [1000, "1.0 kB"],
    [1249, "1.2 kB"],
    [9960, "10 kB"],
    [34_000_000, "34 MB"],
    [999_400, "999 kB"],
    [999_600, "1.0 MB"],
    [3_400_000_000, "3.4 GB"],
    [2_000_000_000_000, "2.0 TB"],
  ])("%d", (bytes, text) => {
    expect(sizeText(bytes)).toBe(text)
  })
})

describe("itemList", () => {
  test("groups by the folder an item lies in, in the order of the first of each", () => {
    const list = itemList([
      { path: "inbox/scans/a.pdf", kind: "file", bytes: 512 },
      { path: "Projects/Acme/drafts/job", kind: "folder", bytes: 1200 },
      { path: "inbox/scans/shortcut", kind: "link", bytes: 7 },
    ])
    expect(list).toBe(
      ["inbox/scans/", "  a.pdf  512 B", "  shortcut  link", "Projects/Acme/drafts/", "  job/  1.2 kB"].join("\n"),
    )
  })

  test("lets no name draw a line or hide", () => {
    const list = itemList([
      { path: "drafts/a\nb/c\r\u2028\u202e\u200b.txt", kind: "file", bytes: 1 },
      { path: "drafts/a\nb/d\u0007", kind: "file", bytes: 1 },
    ])
    expect(list).toBe(
      ["drafts/a<U+000A>b/", "  c<U+000D><U+2028><U+202E><U+200B>.txt  1 B", "  d<U+0007>  1 B"].join("\n"),
    )
  })

  test("draws the arrow between an item and its place alone, whatever a name holds", () => {
    const path = "inbox/a → b/a.csv → docs/a.csv  3 B"
    // A line's own path ends at the last "/", so the name here is what follows it.
    expect(itemList([{ path, to: "in/x → y", kind: "file", bytes: 1 }])).toBe(
      ["inbox/a <U+2192> b/a.csv <U+2192> docs/", "  a.csv  3 B → in/x <U+2192> y  1 B"].join("\n"),
    )
  })
})

const description = (body: string): CallDescription => ({
  headline: { text: "About to move {name} into the trash", values: { name: 'a "b"\n' } },
  facts: [{ label: "Size", value: { text: "{size} in {files} files", values: { size: "1 B", files: 2 } } }],
  text: { label: "Items", body },
})

describe("asMessage", () => {
  test("is the headline, the facts and the list, values quoted as a prompt quotes them", () => {
    expect(asMessage(description("drafts/\n  a  1 B"))).toBe(
      'About to move "a \\"b\\"<U+000A>" into the trash\nSize: 1 B in 2 files\n\ndrafts/\n  a  1 B',
    )
  })
})

describe("promptUnits", () => {
  const unitsOf = (body: string) => promptUnits({ facts: [], text: { label: "Items", body } })

  test.each<[string, number]>([
    ["a", 1],
    ["\u{1F600}", 2],
    ['"', 6],
    ["'", 6],
    ["&", 9],
    ["<", 8],
    [">", 8],
    ...[..."\\*_~`|#-.!()[]{}+=@"].map((character): [string, number] => [character, 2]),
  ])("counts %s as %d", (character, units) => {
    expect(unitsOf(character) - unitsOf("")).toBe(units)
  })

  test("adds what a prompt adds of its own", () => {
    expect(unitsOf("")).toBe(100)
  })
})

describe("requireReadable", () => {
  const tooMany = (of: CallDescription, items: number, options = {}) => {
    try {
      requireReadable(of, items, options)
    } catch (error) {
      return error as { code: string; message: string; details: unknown }
    }
    return undefined
  }

  test("refuses a list longer than the text of a prompt", () => {
    expect(tooMany(description("x".repeat(MAX_TEXT_LENGTH)), 3)).toBeUndefined()
    expect(tooMany(description("x".repeat(MAX_TEXT_LENGTH + 1)), 3)).toMatchObject({
      code: "invalid_argument",
      message: "The list of these 3 items is longer than a person can read in the prompt. Move fewer in one call.",
      details: { reason: "too_many" },
    })
  })

  test("counts the headline, the facts and the list together against prompt_max_chars", () => {
    const shown = description("drafts/\n  a  1 B")
    const whole = promptUnits(shown)
    expect(tooMany(shown, 3, { prompt_max_chars: whole })).toBeUndefined()
    expect(tooMany(shown, 3, { prompt_max_chars: whole - 1 })).toBeDefined()
  })

  test("says of a single item that it is for the person to move", () => {
    expect(tooMany(description("x".repeat(300)), 1, { prompt_max_chars: 300 })!.message).toBe(
      "The list of this item is longer than a person can read in the prompt. Move it with your own tools.",
    )
  })
})

test("the pin of a call follows each path and pin, in order", () => {
  const items = [
    { path: "a", pin: "1" },
    { path: "b", pin: "2" },
  ]
  expect(itemsPin(items)).toMatch(/^[0-9a-f]{64}$/)
  expect(itemsPin([...items])).toBe(itemsPin(items))
  expect(itemsPin([...items].reverse())).not.toBe(itemsPin(items))
  expect(itemsPin([items[0]!, { path: "b", pin: "3" }])).not.toBe(itemsPin(items))
})
