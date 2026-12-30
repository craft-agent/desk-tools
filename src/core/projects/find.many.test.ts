import { afterEach, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { emptyCommand, INIT_COMMAND, makeFolders, removeTemporaryFolders } from "../layout/load.testing"
import { trashAddTool } from "../trash/add"
import { cardDesk } from "./known.testing"

const PROJECTS = 300
const ITEMS = 50
const MOST_MS = 1000

afterEach(removeTemporaryFolders)

const nameOf = (at: number) => `p${String(at).padStart(3, "0")}`

test(`finds ${ITEMS} items by the names of records among ${PROJECTS} projects in well under a second`, async () => {
  const numbers = Array.from({ length: PROJECTS }, (_, at) => at)
  const records = Object.fromEntries(
    numbers.map((at) => [`Projects/${nameOf(at)}`, { names: [`Shop ${at}`, `Site ${at}`, `S${at}`] }]),
  )
  const folders = numbers.map((at) => `Projects/${nameOf(at)}`)
  const { root, file } = await cardDesk([{ name: "Projects" }], folders, records)
  const paths = []
  for (let at = 0; at < ITEMS; at++) {
    await makeFolders(root, `Projects/${nameOf(at)}/drafts/job`)
    await writeFile(join(root, `Projects/${nameOf(at)}/drafts/job/a.txt`), "x")
    paths.push(`Projects/Shop ${at}/drafts/job/a.txt`)
  }
  const tool = trashAddTool(INIT_COMMAND, emptyCommand)
  const context = { cwd: "/", options: { layout_file: file, prompt_max_chars: 4000 } }
  const started = performance.now()
  const measured = await tool.measure!({ paths }, context)
  expect(performance.now() - started).toBeLessThan(MOST_MS)
  expect(measured.from).toHaveLength(ITEMS)
})
