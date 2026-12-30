import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chmod, rename, symlink } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { box, recordOf } from "../core/trash/read.testing"
import { inTrash, letGoFiles } from "../core/trash/empty.testing"
import { add, DRAFTS, HIDDEN, namesIn, put } from "../core/writes/writes.testing"
import { PROJECT_PROFILE } from "../entry/profile"
import { PROJECT } from "../project"
import { cli } from "./testing"
import { trash } from "./trash.testing"

afterEach(removeTemporaryFolders)

const DAY = "\\d{4}-\\d{2}-\\d{2}"

const nothingDeleted = `${PROJECT.cli}: Nothing was deleted.\n`

/** A desk with a file of Acme's and one of the inbox's let go, and the flags that name its layout. */
async function desk() {
  const made = await letGoFiles("note.md")
  await put(made.root, "inbox/scans/a.pdf", "a".repeat(1200))
  await add(made.file, ["inbox/scans/a.pdf"])
  return { ...made, flags: ["empty", "--layout-file", made.file] }
}

describe("what a run shows and asks", () => {
  test("the boxes by home, the sum, what was left out, and one question", async () => {
    const { flags } = await desk()
    const run = await trash(flags, { answer: "n" })
    expect(run.stdout).toMatch(
      new RegExp(
        [
          "^inbox: 1 item, 1\\.2 kB",
          `  inbox/scans/a\\.pdf  ${DAY}  1\\.2 kB  1 file`,
          "Projects/Acme: 1 item, 7 B",
          `  Projects/Acme/drafts/note\\.md  ${DAY}  7 B  1 file`,
          "",
          "2 items in all, 1\\.2 kB\\.",
          "Closed to this command: Projects\\. With --clearance restricted it is shown as well\\.",
          "$",
        ].join("\n"),
      ),
    )
    expect(run.asked).toEqual(["Delete these 2 items for good? Type 2 to agree: "])
    expect(run.stderr).toStartWith("Looking through the trashes.\n")
  })

  test("marks, and what it does not take", async () => {
    const { root, flags } = await desk()
    await box(root, "Projects/Ledger", 1, recordOf("drafts/r.txt", { reason: "replaced" }))
    await box(root, "Projects/Ledger", 2, recordOf("drafts/e.txt"), { item: false })
    const begun = await box(root, "Projects/Ledger", 3, recordOf("drafts/x", { bytes: 9 }))
    await rename(join(root, begun), join(root, "Projects/Ledger/.trash/.emptying-0123456789ab"))
    await put(root, "Projects/Ledger/.trash/by\u202Ehand/a")
    const { stdout } = await trash([...flags, "--check", "--project", "Ledger"])
    expect(stdout.replace(new RegExp(DAY, "g"), "DAY")).toBe(
      [
        "Projects/Ledger: 3 items, 2 B",
        "  Projects/Ledger/drafts/x  DAY  1 B  1 file  interrupted",
        // The helper writes its file after the time of the record, which is an hour ago.
        "  Projects/Ledger/drafts/r.txt  DAY  1 B  1 file  replaced  changed since",
        "  Projects/Ledger/drafts/e.txt  DAY  0 B  0 files  empty",
        "",
        "3 items in all, 2 B.",
        "changed since: something was written there after it was let go. Look at it before you agree.",
        "Not taken, since nobody knows what it is; delete it by hand:",
        "  Projects/Ledger/.trash/by<U+202E>hand",
        "",
      ].join("\n"),
    )
  })

  test("says what the mark of something written since means, after the list", async () => {
    const { root, entries, flags } = await desk()
    await put(root, `${entries[0]}/item/note.md`, "written on")
    const { stdout } = await trash([...flags, "--check"])
    expect(stdout).toContain("10 B  1 file  changed since\n")
    expect(stdout).toContain(
      "2 items in all, 1.2 kB.\nchanged since: something was written there after it was let go. Look at it before you agree.\n",
    )
  })

  test("says that there is nothing, and asks nothing", async () => {
    const { flags } = await letGoFiles().then(({ file }) => ({ flags: ["empty", "--layout-file", file] }))
    const run = await trash(flags, { answer: "y" })
    expect(run).toMatchObject({ code: 0, asked: [] })
    expect(run.stdout).toStartWith("Nothing to delete.\n")
  })
})

describe("the answer", () => {
  test.each(["2", " 2 ", "2\t"])("%p deletes, says how much went, and ends with 0", async (answer) => {
    const { root, flags } = await desk()
    const run = await trash(flags, { answer })
    expect(run.code).toBe(0)
    expect(run.stdout).toEndWith("Deleted 2 items, 1.2 kB.\n")
    expect(run.stderr).toBe(
      "Looking through the trashes.\nDeleting in inbox: 1 item\nDeleting in Projects/Acme: 1 item\n",
    )
    expect(await inTrash(root)).toEqual([])
    expect(await namesIn(root, "inbox/.trash")).toEqual([".gitignore"])
  })

  test.each(["", "y", "yes", "1", "3", "02", "2 items", undefined])("%p deletes nothing", async (answer) => {
    const { root, flags } = await desk()
    const run = await trash(flags, { answer })
    expect([run.code, run.stderr]).toEqual([1, `Looking through the trashes.\n${nothingDeleted}`])
    expect(await inTrash(root)).toHaveLength(1)
  })

  test("is for a person alone: without a terminal nothing is looked at", async () => {
    const run = await trash(["empty", "--layout-file", "/nowhere/layout.json"], { terminal: false, answer: "y" })
    expect(run).toEqual({
      code: 2,
      stdout: "",
      stderr: `${PROJECT.cli}: trash empty deletes for good, so a person runs it, in a terminal where it can ask. --check shows what would go.\n`,
      asked: [],
    })
  })

  test("is not asked for by --check, which needs no terminal and deletes nothing", async () => {
    const { root, flags } = await desk()
    const run = await trash([...flags, "--check"], { terminal: false, answer: "y" })
    expect([run.code, run.asked]).toEqual([0, []])
    expect(await inTrash(root)).toHaveLength(1)
  })

  test("leaves what came or changed while the question was open, and ends with 1", async () => {
    const { root, file, entries, flags } = await desk()
    const run = await trash(flags, {
      answer: async () => {
        await put(root, `${entries[0]}/item/note.md`, "changed")
        await put(root, `${DRAFTS}/late.md`)
        await add(file, [`${DRAFTS}/late.md`])
        return "2"
      },
    })
    expect(run.code).toBe(1)
    expect(run.stdout).toEndWith(
      `Deleted 1 item, 1.2 kB.\nStayed:\n  ${DRAFTS}/note.md (${entries[0]}): changed since it was shown\n`,
    )
    expect(await inTrash(root)).toHaveLength(2)
  })
})

describe("the options", () => {
  test("--project keeps to one project, --no-project to the inbox and the root", async () => {
    const { flags } = await desk()
    const acme = await trash([...flags, "--check", "--project", "acme"])
    expect(acme.stdout).toContain("Projects/Acme: 1 item")
    expect(acme.stdout).not.toContain("inbox")
    const own = await trash([...flags, "--check", "--no-project"])
    expect(own.stdout).toContain("inbox: 1 item")
    expect(own.stdout).not.toContain("Acme")
  })

  test("--older-than keeps what was let go long enough ago", async () => {
    const { root, flags } = await desk()
    await box(root, "Projects/Acme", 1, recordOf("drafts/old.txt", {}, 40))
    const run = await trash([...flags, "--older-than", "40"], { answer: "1" })
    expect(run.stdout).toContain("1 item in all, 1 B.")
    expect(run.asked).toEqual(["Delete this item for good? Type 1 to agree: "])
    expect(await inTrash(root)).toHaveLength(1)
  })

  test("--clearance and --open-places open a restricted project, else it is named by its area alone", async () => {
    const { root, flags } = await desk()
    await box(root, `Projects/${HIDDEN}`, 1, recordOf("drafts/a.txt"))
    const closed = await trash([...flags, "--check"])
    expect(closed.stdout).not.toContain(HIDDEN)
    expect(closed.stdout).toContain("Closed to this command: Projects.")
    for (const open of [["--clearance", " restricted "], [`--open-places=Projects/${HIDDEN}`]]) {
      expect((await trash([...flags, "--check", ...open])).stdout).toContain(`Projects/${HIDDEN}: 1 item`)
    }
    const env = { DESK_TOOLS_CLEARANCE: "restricted" }
    expect((await trash([...flags, "--check"], { env })).stdout).toContain(HIDDEN)
    const hidden = await trash([...flags, "--check", "--project", HIDDEN])
    const unknown = await trash([...flags, "--check", "--project", "Nobody"])
    expect(hidden.code).toBe(1)
    expect(hidden.stderr.replaceAll(HIDDEN, "X")).toBe(unknown.stderr.replaceAll("Nobody", "X"))
  })

  test("reads the layout file from its variable as the tools do", async () => {
    const { file } = await desk()
    const run = await trash(["empty", "--check"], { env: { DESK_TOOLS_LAYOUT_FILE: file } })
    expect(run.stdout).toContain("2 items in all")
  })

  test.each([
    [[]],
    [["list"]],
    [["empty", "all"]],
    [["empty", "--yes"]],
    [["empty", "-y"]],
    [["empty", "--force"]],
    [["empty", "--read-only"]],
    [["empty", "--project", "Acme", "--no-project"]],
    [["empty", "--older-than", "0"]],
    [["empty", "--older-than", "3651"]],
    [["empty", "--older-than", "1.5"]],
    [["empty", "--older-than"]],
    [["empty", "--check=true"]],
    [["empty", "--check", "--clearance", "everyone", "--layout-file", "LAYOUT"]],
  ])("%p is a mistake in the command line", async (argv) => {
    const { file } = await desk()
    const run = await trash(
      argv.map((arg) => (arg === "LAYOUT" ? file : arg)),
      { answer: "y" },
    )
    expect([run.code, run.stdout, run.asked]).toEqual([2, "", []])
    expect(run.stderr).toStartWith(`${PROJECT.cli}: `)
  })

  test("ends with 1 where there is no layout, and says how to make one", async () => {
    const run = await trash(["empty", "--check", "--layout-file", "/nowhere/layout.json"])
    expect(run.code).toBe(1)
    expect(run.stderr).toContain("init --layout-file /nowhere/layout.json")
  })
})

describe("what deleting meets", () => {
  test("a read-only folder goes, and a link to a folder outside goes without it", async () => {
    const { root, file, flags } = await desk()
    await put(root, `${DRAFTS}/job/modules/index.js`)
    await put(root, "Projects/Ledger/docs/kept", "kept")
    await symlink(join(root, "Projects/Ledger/docs"), join(root, `${DRAFTS}/job/out`))
    await chmod(join(root, `${DRAFTS}/job/modules`), 0o555)
    await add(file, [`${DRAFTS}/job`])
    expect((await trash(flags, { answer: "3" })).code).toBe(0)
    expect(await inTrash(root)).toEqual([])
    expect(await namesIn(root, "Projects/Ledger/docs")).toEqual(["kept"])
  })

  test("an interrupt ends it, with what went and what stayed", async () => {
    const { root, entries, flags } = await desk()
    const controller = new AbortController()
    const run = await trash(flags, {
      answer: "2",
      signal: controller.signal,
      onProgress: (text) => {
        if (text.includes("Acme")) controller.abort()
      },
    })
    expect(run.code).toBe(1)
    expect(run.stdout).toEndWith(
      "Deleted 1 item, 1.2 kB.\nStayed:\n  1 item not begun, since the run was interrupted\n",
    )
    expect(existsSync(join(root, entries[0]!, "item/note.md"))).toBe(true)
  })

  test("an interrupt at the question deletes nothing", async () => {
    const { root, flags } = await desk()
    const controller = new AbortController()
    const run = await trash(flags, {
      signal: controller.signal,
      answer: async () => {
        controller.abort()
        return "2"
      },
    })
    expect([run.code, run.stderr]).toEqual([1, `Looking through the trashes.\n${PROJECT.cli}: Cancelled.\n`])
    expect(await inTrash(root)).toHaveLength(1)
  })
})

test("the command line knows it as a person's command", async () => {
  const argv = ["trash", "empty", "--check", "--layout-file", "/nowhere/layout.json"]
  const run = await cli(argv, "", { profile: PROJECT_PROFILE })
  expect([run.code, run.stdout]).toEqual([1, ""])
  expect(run.stderr).toContain("There is no layout at /nowhere/layout.json")
})
