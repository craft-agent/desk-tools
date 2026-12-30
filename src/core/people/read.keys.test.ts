import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { find, list, peopleDesk } from "./read.testing"

afterEach(removeTemporaryFolders)

const AREAS = [{ name: "Projects" }, { name: "Vault", audience: "restricted" }]

const FOLDERS = ["Projects/Acme", "Projects/Beta", "Vault/Merger"]

const HIDDEN = { project: "Vault/Merger", merger_code: 7 }

const LEE = {
  names: ["Lee"],
  colour: "green",
  projects: [HIDDEN, { project: "Projects/Acme", since: 2020 }, HIDDEN, { project: "Projects/Beta", until: 2030 }],
}

describe("the unknown keys of a record", () => {
  test.each([
    ["a lookup", (file: string) => find(file, "Lee")],
    ["a list", (file: string) => list(file)],
  ])("are named by %s at the top, and of the projects that it shows by their place there", async (_, read) => {
    const { file } = await peopleDesk({ lee: LEE }, AREAS, FOLDERS)
    const result = await read(file)
    expect(result.people[0].other_keys).toEqual(["colour", "projects[0].since", "projects[1].until"])
    expect(JSON.stringify(result)).not.toMatch(/merger/i)
  })

  test("are named for every entry to a caller that may see them all", async () => {
    const { file } = await peopleDesk({ lee: LEE }, AREAS, FOLDERS)
    const [person] = (await find(file, "Lee", {}, { clearance: "restricted" })).people
    expect(person.other_keys).toEqual([
      "colour",
      "projects[0].merger_code",
      "projects[1].since",
      "projects[2].merger_code",
      "projects[3].until",
    ])
  })
})
