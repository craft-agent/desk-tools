import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { handleKey, NUMBER_SERVICES, SERVICE_ADDRESSES } from "./handles"

const PAGE = new URL("../../../docs/people.md", import.meta.url)

const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map(([, value]) => value!)

test("the table of the format's page is the one in the code", async () => {
  const page = await readFile(PAGE, "utf8")
  const [, table] = page.split("| Service ")
  const rows = table!.split("\n\n")[0]!.split("\n").slice(2)
  const cells = rows.map((row) => row.split("|").slice(1, 3) as [string, string])
  const addresses = cells.flatMap(([services, taken]) => quoted(services).map((name) => [name, quoted(taken)] as const))
  expect(new Map<string, readonly string[]>(addresses)).toEqual(new Map(SERVICE_ADDRESSES))
  expect(page).toContain("The last three go by telephone numbers.")
  expect(new Set(addresses.slice(-3).map(([name]) => name))).toEqual(new Set(NUMBER_SERVICES))
})

const same = (service: string, a: string, b: string) => {
  const key = handleKey(service, a)
  return key !== "" && key === handleKey(service, b)
}

describe.each([...SERVICE_ADDRESSES].filter(([service]) => !NUMBER_SERVICES.has(service)))(
  "a handle on %s",
  (service, addresses) => {
    const forms = addresses.flatMap((address) =>
      address === "mailto:"
        ? ["mailto:jane-d", "MAILTO:jane-d?subject=hello"]
        : [
            `${address}jane-d`,
            `https://${address}jane-d`,
            `http://www.${address}Jane-D/`,
            `www.${address}jane-d?tab=1`,
            `HTTPS://${address}@jane-d#top`,
          ],
    )

    test.each(["jane-d", "Jane-D", "@jane-d", "jane-d/", " jane-d ", ...forms])("is the same as %s", (form) => {
      expect(same(service, form, "jane-d")).toBe(true)
      expect(same(service, "@JANE-D", form)).toBe(true)
    })

    test.each(["@@jane-d", "jane", "jane-dd", "https://elsewhere.example/jane-d"])("is not %s", (other) => {
      expect(same(service, other, "jane-d")).toBe(false)
    })
  },
)

describe("a number", () => {
  const SPELLINGS = [
    "+1 555 0100",
    "+15550100",
    "001 555 0100",
    "+1-555-0100",
    "+1.555.0100",
    "+1 (555) 0100",
    "[+1] 555\u00a00100",
    "+1\u2011555\u20100100",
    "tel:+15550100",
    "signal.me/#p/+15550100",
    "https://signal.me/#p/+15550100",
    "https://wa.me/+15550100?text=hi",
    "https://wa.me/15550100",
    "wa.me/15550100?text=hi",
    "15550100@s.whatsapp.net",
    "15550100:12@s.whatsapp.net",
    "@15550100@S.WhatsApp.net",
  ]

  describe.each([...NUMBER_SERVICES])("on %s", (service) => {
    test.each(SPELLINGS)("is the same as %s", (spelling) => {
      expect(same(service, spelling, "+1 555 0100")).toBe(true)
    })

    test.each(["1 555 0100", "555 0100", "+1 555 0101", "wa.me/5550100"])("is not %s", (other) => {
      expect(same(service, other, "+1 555 0100")).toBe(false)
    })

    test("without the country is itself alone", () => {
      expect(same(service, "555-0100", "(555) 0100")).toBe(true)
    })
  })

  test.each([
    "15550100@g.us",
    "15550100@c.us",
    "15550100:@s.whatsapp.net",
    "x15550100@s.whatsapp.net",
    "15550100@s.whatsapp.net.example",
  ])("is not what %s holds", (id) => {
    expect(same("whatsapp", id, "+1 555 0100")).toBe(false)
  })

  test("is read from a chat's id on the services of numbers alone", () => {
    expect(handleKey("telegram", "15550100@s.whatsapp.net")).toBe("15550100@s.whatsapp.net")
  })

  test("is none where a link holds nothing or a word", () => {
    expect(handleKey("whatsapp", "https://wa.me/")).toBe("")
    expect(handleKey("whatsapp", "https://wa.me/message")).toBe("message")
  })
})

describe("what is no number on a service of numbers", () => {
  test.each(["Jane.42", "@jane.42", "JANE.42"])("is compared as text, as %s", (form) => {
    expect(same("signal", form, "jane.42")).toBe(true)
  })

  test("keeps what separates its parts", () => {
    expect(same("signal", "jane42", "jane.42")).toBe(false)
    expect(same("phone", "+1 555 0100 work", "+15550100work")).toBe(false)
  })
})

describe("a handle of another service", () => {
  test.each(["team/Jane", "@TEAM/jane"])("is compared as it stands, as %s", (form) => {
    expect(same("forum", form, "team/jane")).toBe(true)
  })

  test.each(["team/jane/", "https://team/jane", "team"])("is not %s", (other) => {
    expect(same("forum", other, "team/jane")).toBe(false)
  })

  test("has its digits counted as text", () => {
    expect(same("forum", "555 0100", "5550100")).toBe(false)
  })

  test("may be named as something that every object has", () => {
    expect(handleKey("constructor", "@Jane")).toBe("jane")
  })
})

describe("the address of an email", () => {
  test.each(["a/b@x.example", "a#b@x.example", "a?b@x.example"])("keeps the marks of %s", (address) => {
    expect(handleKey("email", address)).toBe(address)
  })
})

test.each(["@", "https://github.com/", "github.com/?tab=1"])("nothing is left of %s", (handle) => {
  expect(handleKey("github", handle)).toBe("")
})
