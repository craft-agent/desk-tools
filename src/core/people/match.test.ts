import { describe, expect, test } from "bun:test"
import { personsMeant } from "./match"
import { person, told } from "./match.testing"

const PEOPLE = [
  person("jane-doe", ["Jane Doe", "JD"], { github: ["janedoe"], email: ["jane@acme.example"] }),
  person("jane-roe", ["Jane Roe"], { telegram: ["@jane_r"], phone: ["+1 555 0100"] }),
  person("sam", ["Sam O'Neil", "Mary-Jane"], { github: ["roe"], forum: ["JD"] }),
  person("yamada", ["山田 太郎", "やまだ", "ヤマダ"]),
  person("Kim", ["Kimberly Moss"]),
  person("bo", ["Bo"], { github: ["bo"] }),
]

const meant = (query: string) => told(personsMeant(PEOPLE, query).matches)

describe("a query that means somebody as a whole", () => {
  test.each<[string, string[]]>([
    ["Jane Doe", ["jane-doe name Jane Doe"]],
    ["jane   DOE", ["jane-doe name Jane Doe"]],
    ["ｊａｎｅ　ｄｏｅ", ["jane-doe name Jane Doe"]],
    ["jane-doe", ["jane-doe file"]],
    ["JANE-ROE", ["jane-roe file"]],
    ["janedoe", ["jane-doe handle github"]],
    ["@JaneDoe", ["jane-doe handle github"]],
    ["https://github.com/janedoe/repo", ["jane-doe handle github"]],
    ["mailto:jane@acme.example", ["jane-doe handle email"]],
    ["t.me/jane_r", ["jane-roe handle telegram"]],
    ["001-555-0100", ["jane-roe handle phone"]],
    ["15550100:3@s.whatsapp.net", ["jane-roe handle phone"]],
    ["山田 太郎", ["yamada name 山田 太郎"]],
    ["ﾔﾏﾀﾞ", ["yamada name ヤマダ"]],
  ])("is %s", (query, expected) => {
    expect(meant(query)).toEqual(expected)
  })

  test("gives a handle that is another one's name, and the other one", () => {
    expect(meant("roe")).toEqual(["sam handle github"])
    expect(meant("jd")).toEqual(["jane-doe name JD", "sam handle forum"])
  })

  test("tells the handle first, then the name, then the file", () => {
    expect(meant("Bo")).toEqual(["bo handle github"])
    expect(meant("kim")).toEqual(["Kim file"])
    expect(meant("JD")[0]).toBe("jane-doe name JD")
  })

  test("gives both of two people of one name", () => {
    const twins = [person("a", ["Jane"]), person("b", ["jane"])]
    expect(told(personsMeant(twins, "Jane").matches)).toEqual(["a name Jane", "b name jane"])
  })
})

describe("a part of a name", () => {
  test.each<[string, string[]]>([
    ["jane", ["jane-doe", "jane-roe", "sam"]],
    ["jan", ["jane-doe", "jane-roe", "sam"]],
    ["jane d", ["jane-doe"]],
    ["ne", ["sam"]],
    ["ane", []],
    ["oe", []],
    ["neil", ["sam"]],
    ["O'N", ["sam"]],
    ["moss", ["Kim"]],
    ["山", ["yamada"]],
    ["田", ["yamada"]],
    ["太郎", ["yamada"]],
    ["まだ", ["yamada"]],
    ["ﾔﾏ", ["yamada"]],
    ["田 太", ["yamada"]],
    ["j", []],
    ["J", []],
    ["ｊ", []],
    ["", []],
    ["  ", []],
    ["・", []],
  ])("as %s gives %j", (query, expected) => {
    const { matches, others } = personsMeant(PEOPLE, query)
    expect(matches.map((match) => match.person.person)).toEqual(expected)
    expect(matches.every(({ matchedBy }) => matchedBy === "part_of_a_name")).toBe(true)
    expect(others).toEqual([])
  })

  test("tells the name that holds it", () => {
    expect(meant("mary")).toEqual(["sam part_of_a_name Mary-Jane"])
  })

  test("starts a word behind a letter of a script without spaces", () => {
    const mixed = [person("a", ["山田Jane"])]
    expect(personsMeant(mixed, "ja").matches).toHaveLength(1)
    expect(personsMeant(mixed, "an").matches).toHaveLength(0)
  })

  test("is no match where the query means somebody as a whole", () => {
    expect(meant("Bo")).toHaveLength(1)
    expect(meant("Jane Roe")).toEqual(["jane-roe name Jane Roe"])
  })

  test("of a handle finds nobody", () => {
    expect(meant("janedo")).toEqual([])
    expect(meant("acme.example")).toEqual([])
  })
})

test("a handle of which nothing is left is the handle of nobody", () => {
  const empty = [person("a", ["Ann"], { github: ["https://github.com/"] })]
  expect(personsMeant(empty, "@").matches).toEqual([])
  expect(personsMeant(empty, "github.com/", "github").matches).toEqual([])
})
