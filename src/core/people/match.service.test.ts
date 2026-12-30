import { describe, expect, test } from "bun:test"
import { personsMeant } from "./match"
import { person, told } from "./match.testing"

const PEOPLE = [
  person("a", ["Ann Smith"], { github: ["jane"] }),
  person("b", ["Sam Lee"], { telegram: ["jane"] }),
  person("c", ["Jane"], { matrix: ["jane"] }),
  person("d", ["Jane Roe"]),
  person("jane-x", ["Lou"]),
  person("e", ["Sammy Fox"]),
  person("f", ["Kim"], { telegram: ["sammy"] }),
]

/** The matches, then the others behind a bar. */
function meant(query: string, service?: string): string[] {
  const { matches, others } = personsMeant(PEOPLE, query, service)
  return [...told(matches), "|", ...others]
}

describe("a query with and without a service", () => {
  test.each<[string, string | undefined, string[]]>([
    ["jane", undefined, ["a handle github", "b handle telegram", "c handle matrix", "|", "Jane Roe"]],
    ["jane", "github", ["a handle github", "|"]],
    ["jane", " GitHub ", ["a handle github", "|"]],
    ["jane", "matrix", ["c handle matrix", "|"]],
    ["jane", "forum", ["c name Jane", "|", "Jane Roe"]],
    ["jane-x", undefined, ["jane-x file", "|"]],
    ["jane-x", "forum", ["jane-x file", "|"]],
    ["sammy", undefined, ["f handle telegram", "|", "Sammy Fox"]],
    ["sammy", "forum", ["f handle_elsewhere telegram", "|"]],
    ["sammy", "telegram", ["f handle telegram", "|"]],
    ["ann", undefined, ["a part_of_a_name Ann Smith", "|"]],
    ["ann", "forum", ["a part_of_a_name Ann Smith", "|"]],
    ["jane roe", "github", ["d name Jane Roe", "|"]],
    ["nobody", "github", ["|"]],
    ["", "github", ["|"]],
  ])("%j on %s gives %j", (query, service, expected) => {
    expect(meant(query, service)).toEqual(expected)
  })

  test.each(["constructor", "__proto__", "toString"])("that no record has, as %s, finds no handle", (service) => {
    expect(meant("jane", service)).toEqual(["c name Jane", "|", "Jane Roe"])
  })

  test("is given by a name rather than by a handle elsewhere that the same person has", () => {
    const both = [person("a", ["jd"], { github: ["jd"] })]
    expect(told(personsMeant(both, "jd", "forum").matches)).toEqual(["a name jd"])
    expect(told(personsMeant(both, "jd").matches)).toEqual(["a handle github"])
  })
})

const NUMBERED = ["phone", "whatsapp", "signal"]

describe.each(NUMBERED)("a number that is recorded for %s", (recorded) => {
  const people = [person("a", ["Ann"], { [recorded]: ["+1 555 0100"] })]

  test.each(NUMBERED)("is found by a query on %s as a handle", (asked) => {
    for (const query of ["+15550100", "001 555 0100", "15550100@s.whatsapp.net"]) {
      expect(told(personsMeant(people, query, asked).matches)).toEqual([`a handle ${recorded}`])
    }
  })

  test("is a hint for a query on a service that does not go by numbers", () => {
    expect(told(personsMeant(people, "+15550100", "telegram").matches)).toEqual([`a handle_elsewhere ${recorded}`])
  })
})

describe("the services that go by numbers", () => {
  test("tell the one that was given, where the number is recorded for it too", () => {
    const people = [person("a", ["Ann"], { phone: ["+1 555 0100"], signal: ["+15550100"] })]
    expect(told(personsMeant(people, "+15550100", "signal").matches)).toEqual(["a handle signal"])
    expect(told(personsMeant(people, "+15550100", "whatsapp").matches)).toEqual(["a handle phone"])
  })

  test("are each looked at alone for what is no number", () => {
    const people = [person("a", ["Ann"], { whatsapp: ["ann.42"] }), person("b", ["Bo"], { signal: ["ann.42"] })]
    expect(told(personsMeant(people, "ann.42", "signal").matches)).toEqual(["b handle signal"])
    expect(told(personsMeant(people, "ann.42", "phone").matches)).toEqual([
      "a handle_elsewhere whatsapp",
      "b handle_elsewhere signal",
    ])
  })

  test("do not take in a number of another service", () => {
    const people = [person("a", ["Ann"], { telegram: ["+15550100"] })]
    expect(told(personsMeant(people, "+15550100", "phone").matches)).toEqual(["a handle_elsewhere telegram"])
  })
})

describe("the others", () => {
  const whole = person("a", ["Jane"])
  const beside = (...people: ReturnType<typeof person>[]) => personsMeant([whole, ...people], "jane").others

  test("are of each the first name that holds the query", () => {
    expect(beside(person("b", ["Bo", "Mary Jane", "Jane Fox"]))).toEqual(["Mary Jane"])
  })

  test("name nobody who is among the matches, by whatever other name", () => {
    expect(beside(person("b", ["Jane Roe", "Jane"]))).toEqual([])
  })

  test("are sorted by name, and each name is told once", () => {
    const people = ["jane c", "Jane Roe", "Jane B", "Jane Roe"].map((name, at) => person(`p${at}`, [name]))
    expect(beside(...people)).toEqual(["Jane B", "jane c", "Jane Roe"])
  })

  test("are at most twenty, the first ones by name", () => {
    const names = Array.from({ length: 22 }, (_, at) => `Jane ${String(at).padStart(2, "0")}`)
    const people = [...names].reverse().map((name, at) => person(`p${at}`, [name]))
    expect(beside(...people)).toEqual(names.slice(0, 20))
  })
})
