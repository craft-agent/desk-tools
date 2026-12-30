import { afterEach, describe, expect, test } from "bun:test"
import { rename, symlink } from "node:fs/promises"
import { join } from "node:path"
import { openAs, refusal } from "../layout/desk.testing"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { findProject } from "./find"
import { cardDesk, CARDS, known } from "./known.testing"

afterEach(removeTemporaryFolders)

const UNREAD = " These records cannot be read, and the name can stand in one of them: "

const told = async (file: string, name: string) => refusal(findProject(await openAs(file), name))

describe("a broken record", () => {
  const broken = () =>
    cardDesk([{ name: "Projects" }], ["Projects/Acme", "Projects/Beta"], {
      "Projects/Acme": { names: ["AGS"] },
      "Projects/Beta": '{"version": 1, "names": ["BT"], "status": "gone"}',
    })

  test("takes away its own names and not the folder's", async () => {
    const { file } = await broken()
    expect((await findProject(await openAs(file), "beta")).path).toBe("Projects/Beta")
    expect((await findProject(await openAs(file), "AGS")).path).toBe("Projects/Acme")
  })

  test("is named where a name is not known", async () => {
    const { file } = await broken()
    expect(await told(file, "BT")).toEqual({
      code: "not_found",
      message: `There is no project "BT" that this caller may see.${UNREAD}${CARDS}/Projects/Beta.json.`,
      details: {
        reason: "unknown_project",
        projects: ["Projects/Acme", "Projects/Beta"],
        projects_total: 2,
        unread_records: [`${CARDS}/Projects/Beta.json`],
      },
    })
  })

  test("of a project without a folder leaves it its file's name", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], [], { "Projects/Old Shop": "{" })
    expect((await told(file, "Old Shop")).details).toMatchObject({ reason: "without_folder" })
  })

  test("is one of many, of which the message names ten and the details a hundred", async () => {
    const records = Object.fromEntries(
      Array.from({ length: 105 }, (_, at) => [`Projects/p${String(at).padStart(3, "0")}`, "{"]),
    )
    const { file } = await cardDesk([{ name: "Projects" }], [], records)
    const { message, details } = await told(file, "none")
    const listed = (details as { unread_records: string[] }).unread_records
    expect([listed.length, listed[99]]).toEqual([100, `${CARDS}/Projects/p099.json`])
    expect(message.endsWith(`${UNREAD}${listed.slice(0, 10).join(", ")}.`)).toBe(true)
  })
})

test("a folder of records that is a link is not followed, and the refusal says so", async () => {
  const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], {
    "Projects/Acme": { names: ["AGS"] },
  })
  const elsewhere = join(await temporaryFolder(), CARDS)
  await rename(join(root, CARDS), elsewhere)
  await symlink(elsewhere, join(root, CARDS))
  expect((await known(file)).unread).toEqual([CARDS])
  expect((await findProject(await openAs(file), "Acme")).path).toBe("Projects/Acme")
  expect((await told(file, "AGS")).details).toMatchObject({ unread_records: [CARDS] })
})
