import { afterEach, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { layoutFile, makeFolders, readyLayout, removeTemporaryFolders, temporaryFolder } from "./load.testing"
import { PROBLEM_PARTS } from "./problems"

const PAGE = new URL("../../../docs/layout.md", import.meta.url)

afterEach(removeTemporaryFolders)

test("the example of the format's page is a layout that says what the page says of it", async () => {
  const example = /```json\n([\s\S]*?)\n```/.exec(await readFile(PAGE, "utf8"))?.[1]
  const root = await temporaryFolder()
  await makeFolders(root, "Projects/Acme", "Home/Garden", "Home/Archive")
  const { areas, audiences, folders } = await readyLayout(await layoutFile({ ...JSON.parse(example!), root }))

  expect(folders).toEqual({ drafts: "drafts", inbox: "inbox", trash: ".trash", records: ".records" })
  expect(audiences).toEqual({ drafts: "private", inbox: "restricted" })
  expect(areas.map(({ name, audience }) => [name, audience])).toEqual([
    ["Projects", "private"],
    ["Home", "restricted"],
  ])
  expect(areas.map(({ marks }) => [...marks.values()].map(({ audience }) => audience))).toEqual([
    ["shared"],
    ["private", "restricted"],
  ])
  expect([...areas[0]!.withoutFolder.values()].map(({ name, audience }) => [name, audience])).toEqual([
    ["Merger", "restricted"],
  ])
  const [garden, archive] = [...areas[1]!.marks.values()]
  expect(garden!.form).toEqual({ kept: ["plans"], required: [], other: ["README.md"], free: false })
  expect(archive!.form.free).toBe(true)
})

test("the format's page lists every kind of problem that a refusal can give", async () => {
  const [, section] = (await readFile(PAGE, "utf8")).split("## What makes it invalid")
  const kinds = [...section!.split("\n## ")[0]!.matchAll(/^\| `([a-z_]+)`/gm)].map(([, kind]) => kind!)
  expect(kinds.sort()).toEqual(Object.keys(PROBLEM_PARTS).sort())
})
