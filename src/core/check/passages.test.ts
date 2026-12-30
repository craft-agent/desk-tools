import { afterEach, describe, expect, test } from "bun:test"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { check, placeOf, writeFiles } from "./check.testing"
import { compared, repeatedPassages, sharedPassages } from "./passages"

afterEach(removeTemporaryFolders)

/** The passages of `text` that `above` holds too. */
function shared(text: string, above: string): string[] {
  return sharedPassages(compared(text), [{ path: "AGENTS.md", text: compared(above) }]).map((found) => found.text)
}

const SEVEN = "one two three four five six seven"

describe("passages", () => {
  test("need the weight of eight words", () => {
    expect(shared(`${SEVEN} other`, SEVEN)).toEqual([])
    expect(shared(`Now ${SEVEN} eight.`, `${SEVEN} eight`)).toEqual([`${SEVEN} eight`])
  })

  test("count a character of Japanese as half a word", () => {
    const sixteen = "料金を変える前に必ず本人に聞くこと"
    expect([...sixteen.slice(0, 15)]).toHaveLength(15)
    expect(shared(sixteen.slice(0, 15), sixteen.slice(0, 15))).toEqual([])
    expect(shared(`注意。${sixteen}`, sixteen)).toEqual([sixteen])
  })

  test("are found in mixed text, without regard to case or width", () => {
    const passage = "APIの鍵はkeystowから環境変数として渡すこと"
    expect(shared(`必ず ${passage}。`, "ａｐｉの鍵はKeystowから環境変数として渡すこと")).toEqual([passage])
  })

  test("are found across a line break and given on one line, with the line they start on", () => {
    const text = compared("first\none two three four\n  five six seven eight")
    const above = [{ path: "AGENTS.md", text: compared(`${SEVEN} eight`) }]
    expect(sharedPassages(text, above)).toEqual([{ line: 2, text: `${SEVEN} eight`, with: ["AGENTS.md"] }])
  })

  test("come once from all the guides that hold them, those in most guides first, then the longest", () => {
    const wide = `${SEVEN} eight`
    const long = "red orange yellow green blue indigo violet black white grey brown"
    const short = "north south east west up down left right"
    const guides = [`${wide}. x. ${short}`, `${wide}. y. ${long}. z. ${short}`, `${long}. w. ${wide}`].map(
      (text, at) => ({ path: `${at}`, text: compared(text) }),
    )
    expect(repeatedPassages(guides, [])).toEqual([
      { text: wide, with: ["0", "1", "2"] },
      { text: long, with: ["1", "2"] },
      { text: short, with: ["0", "1"] },
    ])
    expect(repeatedPassages(guides, [compared(`${long} ${short}`)]).map((found) => found.text)).toEqual([wide])
  })

  test("that guides word a little differently come as one, naming every guide that holds a part", () => {
    const sentence = "run the whole test suite twice before you hand anything to review"
    const guides = [
      `always ${sentence}`,
      sentence,
      `${sentence} today`,
      `please ${sentence.replace("review", "others")}`,
    ].map((text, at) => ({ path: `${at}`, text: compared(text) }))
    expect(repeatedPassages(guides, [])).toEqual([{ text: sentence, with: ["0", "1", "2", "3"] }])
  })

  test("take a path or a URL for one word, so that a link in two guides is no passage", () => {
    const link = "See [the notes](https://example.com/a/b/c/d/e/f/g/h.md) and `docs/a/b/c/d/e/f.md`."
    expect(shared(link, link)).toEqual([])
    const long = `Read docs/pricing.md, then ${SEVEN}.`
    expect(shared(long, `read docs/pricing.md then ${SEVEN}`)).toEqual([long.slice(0, -1)])
  })

  test("do not take a Japanese sentence that holds a slash for one word", () => {
    const sentence = "開発と本番/検証の環境では必ず別の鍵を使うようにしてください"
    expect(shared(sentence, sentence)).toEqual([sentence])
    const around = "詳しくはdocs/pricing.mdを読んでから値段を変えること"
    expect(shared(around, around)).toEqual([around])
  })

  test.each([
    ["English", () => Array.from({ length: 20_000 }, (_, at) => `w${at % 997}`).join(" ")],
    ["Japanese", () => "料金を変える前に必ず本人に聞くこと。".repeat(5600)],
  ])("of 100,000 characters of %s are compared in well under a second", (_name, make) => {
    const text = make().slice(0, 100_000)
    const started = performance.now()
    const one = compared(text)
    sharedPassages(one, [{ path: "AGENTS.md", text: compared(text) }])
    repeatedPassages(
      [
        { path: "a", text: one },
        { path: "b", text: compared(text) },
      ],
      [],
    )
    expect(performance.now() - started).toBeLessThan(1000)
  })

  test("repeated in an area are its finding, ten at most, with all of them counted", async () => {
    const lines = Array.from({ length: 12 }, (_, at) => `a${at} b${at} c${at} d${at} e${at} f${at} g${at} h${at}.`)
    const names = ["Acme", "Ledger", "Orchard"]
    const folders = names.map((name) => `Projects/${name}`)
    const { root, file } = await deskOf([{ name: "Projects" }], folders)
    const guides = names.map((name) => [`Projects/${name}/AGENTS.md`, lines.join(`\n${name}.\n`)])
    await writeFiles(root, Object.fromEntries(guides))
    const found = placeOf(await check(file), "Projects")
    expect([found.guide_findings.length, found.guide_findings_total]).toEqual([10, 12])
    expect(found.guide_findings[0]).toMatchObject({ with: guides.map(([path]) => path), with_total: 3 })
    expect((await check(file, { project: "Acme" })).places).toEqual([])
  })
})
