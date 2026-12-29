import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { deskOf, makeFolders, removeTemporaryFolders, withMode } from "../layout/load.testing"
import type { ToolOptions } from "../tool"
import { check, FORM, placeOf, writeFiles } from "./check.testing"

afterEach(removeTemporaryFolders)

async function desk(changes: Record<string, unknown> = {}) {
  const folders = ["Projects/Acme/docs", "Projects/Ledger/docs", "scratch"]
  return deskOf([{ name: "Projects" }], folders, { form: FORM, ...changes })
}

/** The paths that a guide with this text, at a place, is found to name and not to have. */
async function missing(
  { root, file }: { root: string; file: string },
  text: string,
  place = "Projects/Acme",
  options: ToolOptions = {},
): Promise<string[]> {
  await writeFiles(root, { [join(place, "AGENTS.md")]: text })
  const found = placeOf(await check(file, {}, options), place)
  const paths = (found?.guide_findings ?? []).filter((finding: { kind: string }) => finding.kind === "missing_path")
  return paths.map((finding: { text: string }) => finding.text)
}

const PASSED_OVER = [
  ["angle brackets", "`docs/<name>.md`"],
  ["a star", "`docs/*.md`"],
  ["a question mark", "`docs/v?.md`"],
  ["braces", "`docs/{a,b}.md`"],
  ["square brackets", "`docs/[id].md`"],
  ["a variable", "`docs/$NAME.md`"],
  ["a bar", "`docs/a|b`"],
  ["an ellipsis", "`docs/….md`"],
  ["three dots", "`docs/...`"],
  ["a scheme in code", "`https://example.com/docs/a.md`"],
  ["a scheme in a link", "[a](https://example.com/a.md) [b](mailto:a@example.com)"],
  ["an absolute path", "`/docs/a.md` [a](/docs/a.md)"],
  ["a path from home", "`~/docs/a.md` [a](~/a.md)"],
  ["nothing but a fragment", "[a](#section) [b]()"],
  ["a bare folder of the layout", "`drafts/` `inbox/` `data/` `./data/` `.trash/` `Projects/` [a](data)"],
  ["a fenced block", "```sh\ncat `docs/gone.md`\n[a](gone.md)\n```"],
  ["a fence in a list", "1. Run:\n\n    ~~~\n    `docs/gone.md`\n    ~~~"],
  ["a comment", "<!--\n`docs/gone.md` [a](gone.md)\n-->"],
  ["a link written as code", "Write `[a](gone.md)` like this."],
  ["a name of another place", "`owner/name` `text/html` `src/index.ts`"],
  ["a way off the desk", "`../../../gone/a.md`"],
  ["a way back out of a name", "`docs/../gone.md`"],
  ["a trash", "`.trash/gone.md`"],
] as const

describe("the paths a guide names", () => {
  test.each(PASSED_OVER)("are passed over: %s", async (_name, text) => {
    expect(await missing(await desk(), text)).toEqual([])
  })

  test("are passed over where they are the bare name of a further entry of the form", async () => {
    const made = await desk({ form: { ...FORM, other: ["repos", "notes.md"] } })
    expect(await missing(made, "No `repos/` here, nor `./repos/`. Keep [notes](notes.md).")).toEqual([])
    expect(await missing(made, "See `repos/tool`.")).toEqual(["repos/tool"])
  })

  test("are read from the guide's folder and from the desk's root", async () => {
    const made = await desk()
    await writeFiles(made.root, { "Projects/Acme/docs/spec.md": "", "Projects/Ledger/docs/plan.md": "" })
    const there =
      "`docs/spec.md` `./docs/spec.md` `../Ledger/docs/plan.md` `Projects/Ledger/docs/plan.md` [a](docs/spec.md)"
    expect(await missing(made, there)).toEqual([])
    const not = "`docs/gone.md`, `./gone` and `../Ledger/gone.md`; `Projects/Ledger/gone.md`.\n[a](gone.md)"
    expect(await missing(made, not)).toEqual([
      "docs/gone.md",
      "./gone",
      "../Ledger/gone.md",
      "Projects/Ledger/gone.md",
      "gone.md",
    ])
  })

  test("are read from an area's folder and from the root", async () => {
    const made = await desk()
    await writeFiles(made.root, { "Projects/index.md": "" })
    const text = "`Acme/docs/` `Projects/index.md` `./index.md` `Acme/gone.md` `Projects/Nobody/a.md`"
    expect(await missing(made, text, "Projects")).toEqual(["Acme/gone.md", "Projects/Nobody/a.md"])
    expect(await missing(made, "`scratch/gone.md` `Projects/gone.md`", ".")).toEqual(["Projects/gone.md"])
  })

  test("lose a fragment and the punctuation around them, and a link's target is decoded", async () => {
    const made = await desk()
    await writeFiles(made.root, { "Projects/Acme/docs/a b.md": "" })
    const text = '[a](docs/a%20b.md#part) [b](<docs/a b.md>) [c](docs/a%20b.md "Title")\n\n[d]: docs/a%20b.md'
    expect(await missing(made, text)).toEqual([])
    const gone = "[a](docs/c%20d.md#part) `docs/e.md#f`;\n\n[b]: docs/g.md"
    expect(await missing(made, gone)).toEqual(["docs/c d.md", "docs/e.md", "docs/g.md"])
  })

  test("are found in Japanese names", async () => {
    const made = await desk()
    await writeFiles(made.root, { "Projects/Acme/docs/仕様書.md": "" })
    expect(await missing(made, "値段を変える前に`docs/仕様書.md`と`docs/料金表.md`を読む。")).toEqual([
      "docs/料金表.md",
    ])
  })

  test("are unknown past a link or a repository, and not there past a file", async () => {
    const made = await desk()
    const { root } = made
    await makeFolders(root, "Projects/Acme/docs/repo/.git/objects", "Projects/Acme/docs/repo/.git/refs")
    await writeFiles(root, { "Projects/Acme/docs/repo/.git/HEAD": "", "Projects/Acme/docs/spec.md": "" })
    await symlink(join(root, "nowhere"), join(root, "Projects", "Acme", "docs", "link"))
    const text = "`docs/link` `docs/link/a.md` `docs/repo/gone.md` `docs/spec.md/more`"
    expect(await missing(made, text)).toEqual(["docs/spec.md/more"])
  })

  test("are unknown in an inbox or drafts folder that is closed", async () => {
    const closed = { audience: "restricted" }
    const made = await desk({ inbox: { folder: "inbox", ...closed }, drafts: { folder: "drafts", ...closed } })
    const text = "`inbox/mail/gone` `drafts/gone/a`"
    expect(await missing(made, text, ".")).toEqual([])
    const open = { open_places: ["inbox", "drafts"] }
    expect(await missing(made, text, ".", open)).toEqual(["inbox/mail/gone", "drafts/gone/a"])
  })

  test("are told by line, each once on a line", async () => {
    const made = await desk()
    await writeFiles(made.root, {
      "Projects/Acme/AGENTS.md": "```\nx\n```\n`./a` [a](./a)\n<!--\n-->\r\n`x\n./b`\n",
    })
    expect(placeOf(await check(made.file), "Projects/Acme").guide_findings).toEqual([
      { kind: "missing_path", line: 4, text: "./a" },
      { kind: "missing_path", line: 8, text: "./b" },
    ])
  })

  test("are tried with the words after them, for a name with a space", async () => {
    const made = await desk()
    await makeFolders(made.root, "Projects/Acme/docs/Old plans")
    await writeFiles(made.root, { "Projects/Acme/docs/Price list.md": "", "Projects/Acme/docs/My notes #2.md": "" })
    const there =
      "`cat docs/Price list.md | head` `docs/Old plans/` `docs/Price list.md, then stop` `docs/My notes #2.md:4`"
    expect(await missing(made, there)).toEqual([])
    const not = "`docs/Price of it` `cp docs/gone.md ../Ledger <name>` `docs/Old\nplans2`"
    expect(await missing(made, not)).toEqual(["docs/Price", "docs/gone.md", "docs/Old"])
  })

  test("are not reported where a longer name with a space may not be looked at", async () => {
    const made = await desk()
    await writeFiles(made.root, { "Projects/Acme/docs/a b": "" })
    await symlink(join(made.root, "nowhere"), join(made.root, "Projects", "Acme", "docs", "gone to"))
    expect(await missing(made, "`docs/gone to/x.md` `docs/a b/c`")).toEqual(["docs/a"])
  })

  test("lose the line and column after them", async () => {
    const made = await desk()
    await writeFiles(made.root, { "Projects/Acme/docs/spec.md": "" })
    expect(await missing(made, "`docs/spec.md:12` `docs/spec.md:12:3.` [a](docs/spec.md:7) [b](spec.md:7)")).toEqual([
      "spec.md",
    ])
    expect(await missing(made, "`docs/gone.md:12:3`")).toEqual(["docs/gone.md"])
  })

  test("that start with a dot are passed over after a change of folder in the same code", async () => {
    const made = await desk()
    expect(await missing(made, "`cd tool && ./run.sh ../in` `(cd x; ./y)`")).toEqual([])
    expect(await missing(made, "`./run.sh && cd tool` `cd tool && cat docs/gone.md` `./other`")).toEqual([
      "./run.sh",
      "docs/gone.md",
      "./other",
    ])
  })

  test.each(["- ```", "* ```", "+ ~~~", "1. ```", "12) ```", "> - ```sh"])(
    "are not looked for in a fence that stands behind a list mark: %s",
    async (opening) => {
      const fence = opening.includes("~") ? "~~~" : "```"
      const text = `${opening}\n  cat \`docs/gone.md\`\n  ${fence}\n\`docs/after.md\``
      expect(await missing(await desk(), text)).toEqual(["docs/after.md"])
    },
  )

  test("are not looked for after a comment or a fence that is never closed", async () => {
    const made = await desk()
    expect(await missing(made, "`./a`\n<!-- left open\n`./b`")).toEqual(["./a"])
    expect(await missing(made, "`./a`\n```\n`./b`")).toEqual(["./a"])
  })

  test("are told in a project that is itself under git", async () => {
    const made = await desk()
    const git = "Projects/Acme/.git"
    await makeFolders(made.root, `${git}/objects`, `${git}/refs`)
    await writeFiles(made.root, { [`${git}/HEAD`]: "" })
    expect(await missing(made, "`docs/gone.md` `Projects/Acme/gone.md`")).toEqual([
      "docs/gone.md",
      "Projects/Acme/gone.md",
    ])
  })

  test.skipIf(process.getuid?.() === 0)("into an area that cannot be listed are unknown", async () => {
    const made = await deskOf([{ name: "Projects" }, { name: "Home" }], ["Home/Garden"])
    await withMode(join(made.root, "Home"), 0o111, async () => {
      expect(await missing(made, "`Home/gone.md` `Home/Garden/gone.md`", ".")).toEqual([])
    })
    expect(await missing(made, "`Home/gone.md`", ".")).toEqual(["Home/gone.md"])
  })
})
