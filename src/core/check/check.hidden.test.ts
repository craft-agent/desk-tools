import { afterEach, describe, expect, test } from "bun:test"
import { refusal } from "../layout/desk.testing"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { check, FORM, placeOf } from "./check.testing"

afterEach(removeTemporaryFolders)

/**
 * A desk with a project in view and, where asked for, a restricted one with
 * something to put right; `closed` is another that is there either way.
 */
async function desk({ secret, closed = false }: { secret: boolean; closed?: boolean }) {
  const hidden = [...(secret ? ["Secret"] : []), ...(closed ? ["Vault"] : [])]
  const projects = hidden.map((name) => ({ name, audience: "restricted" }))
  const folders = ["Projects/Acme/docs", ...hidden.map((name) => `Projects/${name}/scratch`)]
  return deskOf([{ name: "Projects", projects }], folders, { form: FORM })
}

async function without(file: string) {
  const { root: _root, left_out, ...rest } = await check(file)
  return { rest, left_out }
}

describe("the check beside a hidden project", () => {
  test("is the same, word for word, where the project is not there", async () => {
    const there = await without((await desk({ secret: true, closed: true })).file)
    const not = await without((await desk({ secret: false, closed: true })).file)
    expect(there).toStrictEqual(not)
    expect(there).toMatchObject({
      rest: {
        places: [],
        projects_total: 1,
        projects_checked: 1,
        projects_in_order: 1,
      },
      left_out: ["Projects"],
    })
  })

  test("differs only in what left_out says where nothing else of the area is closed", async () => {
    const there = await without((await desk({ secret: true })).file)
    const not = await without((await desk({ secret: false })).file)
    expect(there.rest).toStrictEqual(not.rest)
    expect([there.left_out, not.left_out]).toEqual([["Projects"], []])
  })

  test("answers for it as for a project that nobody has", async () => {
    const { file } = await desk({ secret: true })
    const [hidden, nobody] = await Promise.all(["Secret", "Nobody"].map((project) => refusal(check(file, { project }))))
    expect(hidden).toEqual({
      ...nobody!,
      message: nobody!.message.replace("Nobody", "Secret"),
    })
    expect(hidden!.code).toBe("not_found")
  })

  test("looks at it where the caller may see it", async () => {
    const { file } = await desk({ secret: true })
    const result = await check(file, {}, { clearance: "restricted" })
    expect(placeOf(result, "Projects/Secret")).toMatchObject({
      unknown: ["scratch"],
    })
  })
})
