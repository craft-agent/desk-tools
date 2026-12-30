import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { openAs } from "../layout/desk.testing"
import { INIT_COMMAND, removeTemporaryFolders } from "../layout/load.testing"
import { invoke } from "../tool"
import { trashRestoreTool } from "../trash/restore"
import { context } from "./calls.testing"
import { edit, editDesk, HAND, recordText } from "./edit.testing"
import { findProject } from "./find"
import { cardDesk, CARDS } from "./known.testing"
import { listedPaths, list, view } from "./read.testing"
import { modeOf, snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const ACME = "Projects/Acme"

describe("a new main name", () => {
  test.each(["Ledger", "Acme", "AGS", "Acme Garden Shop", "Projects/Ledger"])("is found as %s", async (name) => {
    const { file } = await editDesk()
    await edit(file, { project: "AGS", main_name: "Ledger" })
    expect((await view(file, name)).project.path).toBe(ACME)
    expect((await findProject(await openAs(file), name)).path).toBe(ACME)
  })

  test("comes first among the names of the result, which is what view gives", async () => {
    const { file, root } = await editDesk()
    const result = await edit(file, { project: "Acme", main_name: "Ledger" })
    expect(result.project).toEqual((await view(file, "Acme")).project)
    expect(result.project.names).toEqual(["Ledger", "Acme Garden Shop", "AGS"])
    expect(result).toMatchObject({ root, changed: ["names"], restore_to: `${CARDS}/${ACME}.json` })
  })

  test("is no change of the folder or of anything in it", async () => {
    const { file, root } = await editDesk(HAND, [`${ACME}/docs`])
    await writeFile(join(root, ACME, "docs/plan.md"), "plan")
    const before = [await snapshot(join(root, "Projects")), (await lstat(join(root, ACME))).mtimeMs]
    await edit(file, { project: "Acme", main_name: "Ledger", status: "ended" })
    expect([await snapshot(join(root, "Projects")), (await lstat(join(root, ACME))).mtimeMs]).toEqual(before)
  })
})

describe("a status", () => {
  test("of ended takes the project out of the list, and active brings it back", async () => {
    const { file } = await editDesk()
    await edit(file, { project: "Acme", status: "ended" })
    expect(listedPaths(await list(file))).toEqual(["Projects/Beta"])
    expect(listedPaths(await list(file, { status: "ended" }))).toEqual([ACME])
    await edit(file, { project: "Acme", status: "active" })
    expect(listedPaths(await list(file))).toEqual([ACME, "Projects/Beta"])
  })
})

describe("the version before", () => {
  test("comes back from the trash with the same bytes, by what the result gives", async () => {
    const { file, root } = await editDesk()
    await chmod(join(root, CARDS, `${ACME}.json`), 0o640)
    const { replaced, restore_to } = await edit(file, { project: "Acme", main_name: "Ledger" })
    const changed = await recordText(root)
    expect(await modeOf(root, restore_to)).toBe(0o640)
    const restore = trashRestoreTool(INIT_COMMAND)
    const items = [{ entry: replaced, to: restore_to, replace: true }]
    const back: any = await invoke(restore, { items }, context(file))
    expect(back.errors).toBeUndefined()
    expect([await recordText(root), await modeOf(root, restore_to)]).toEqual([HAND, 0o640])
    expect(await recordText(root)).not.toBe(changed)
  })
})

describe("a record", () => {
  test("of a project without a folder is changed too", async () => {
    const areas = [{ name: "Projects", projects: [{ name: "OldShop", folder: "none" }] }]
    const { file, root } = await cardDesk(areas, ["Projects"], { "Projects/OldShop": {} })
    const result = await edit(file, { project: "OldShop", summary: "Closed." })
    expect(result.project).toMatchObject({ has_folder: false, summary: "Closed." })
    expect(JSON.parse(await recordText(root, "Projects/OldShop"))).toEqual({ version: 1, summary: "Closed." })
  })

  test("that is spelled otherwise than its folder stays where it is", async () => {
    const { file, root } = await cardDesk([{ name: "Projects" }], [ACME], { "Projects/ACME": {} })
    const result = await edit(file, { project: "Acme", summary: "S." })
    expect(result.restore_to).toBe(`${CARDS}/Projects/ACME.json`)
    expect(Object.keys(await snapshot(join(root, CARDS, "Projects")))).toEqual(["ACME.json"])
  })

  test("with a byte order mark is written without it", async () => {
    const { file, root } = await editDesk(`﻿{"version":1}`)
    await edit(file, { project: "Acme", summary: "S." })
    expect(await recordText(root)).toBe('{\n  "version": 1,\n  "summary": "S."\n}\n')
  })
})
