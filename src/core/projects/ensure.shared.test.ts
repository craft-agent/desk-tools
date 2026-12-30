import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ensure, refused } from "./ensure.testing"
import { cardDesk } from "./known.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const AREAS = [{ name: "Projects" }, { name: "Work" }]

const records = { "Projects/Quay": { names: ["AGS", "Tool House"] }, "Projects/Gone": { names: ["Old"] } }

const desk = () => cardDesk(AREAS, ["Projects/Quay", "Work/Dock"], records)

describe("a name that another project has", () => {
  test("is refused, for a new folder's name and for a given one", async () => {
    const { root, file } = await desk()
    const before = await snapshot(root)
    expect(await refused(file, { area: "Projects", name: "ags" })).toEqual({
      code: "invalid_argument",
      message:
        '"ags" is a name of Projects/Quay already. Choose another, or say shared_name: true where the person wants both to have it.',
      details: {
        reason: "shared_name",
        names: [{ name: "ags", projects: ["Projects/Quay"] }],
        projects: ["Projects/Quay"],
      },
    })
    const told = await refused(file, { area: "Projects", name: "Dock", names: ["tool  house", "Old", "New"] })
    expect(told.details).toMatchObject({
      names: [
        { name: "Dock", projects: ["Work/Dock"] },
        { name: "tool  house", projects: ["Projects/Quay"] },
        { name: "Old", projects: ["Projects/Gone"] },
      ],
    })
    expect(await snapshot(root)).toEqual(before)
  })

  test("is given where the call says so", async () => {
    const { file } = await desk()
    const result = await ensure(file, { area: "Projects", name: "AGS", shared_name: true })
    expect(result.created).toBe(true)
  })

  test("is refused for the name of a record without a folder", async () => {
    const { file } = await desk()
    const told = await refused(file, { area: "Projects", name: "Old", no_folder: true })
    expect(told.details).toMatchObject({ reason: "shared_name" })
  })

  test("is told once however often the call gives it", async () => {
    const { file } = await desk()
    const told = await refused(file, { area: "Projects", name: "Beta", names: ["AGS", "ags"] })
    expect(told.details).toMatchObject({ names: [{ name: "ags", projects: ["Projects/Quay"] }] })
  })

  test("says nothing of the names that the record has already", async () => {
    const shared = { "Projects/Quay": { names: ["AGS"] }, "Projects/Dock": { names: ["AGS"] } }
    const { file } = await cardDesk(AREAS, ["Projects/Quay"], shared)
    expect(await ensure(file, { area: "Projects", name: "Quay", names: ["AGS"] })).toMatchObject({ made: [] })
    const without = await ensure(file, { area: "Projects", name: "Dock", no_folder: true, names: ["AGS"] })
    expect(without).toMatchObject({ made: [], recorded: false })
  })

  test("says nothing of the name that a folder has already", async () => {
    const { file } = await desk()
    const result = await ensure(file, { area: "Work", name: "Dock", names: ["Dock", "Pier"] })
    expect(result.recorded).toBe(true)
    const twice = await cardDesk(AREAS, ["Projects/Dock", "Work/Dock"])
    expect(await ensure(twice.file, { area: "Work", name: "Dock" })).toMatchObject({ made: [] })
  })
})
