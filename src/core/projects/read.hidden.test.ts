import { afterEach, describe, expect, test } from "bun:test"
import { refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cardDesk, putCard } from "./known.testing"
import { list, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const CARD = {
  names: ["Big Deal", "BD", "Shop"],
  organization: "BETA CLUB",
  summary: "A secret.",
  status: "ended",
}

const merger = (changes: Record<string, unknown> = {}) => ({ name: "Merger", audience: "restricted", ...changes })

type Hidden = { kind: string; audience: string; entries: unknown[]; folders: string[] }

const HIDDEN: Hidden[] = [
  { kind: "a folder marked as closed", audience: "private", entries: [merger()], folders: ["Vault/Merger"] },
  {
    kind: "a marked project without a folder",
    audience: "private",
    entries: [merger({ folder: "none" })],
    folders: [],
  },
  { kind: "a project without a folder in a closed area", audience: "restricted", entries: [], folders: [] },
  { kind: "a folder in a closed area", audience: "restricted", entries: [], folders: ["Vault/Merger"] },
]

/** `Vault`, which sorts after the area of what is seen, holds the hidden project where it is there. */
async function desk({ audience, entries, folders }: Hidden, there: boolean) {
  const areas = [{ name: "Vault", audience, projects: there ? entries : [] }, { name: "Work" }]
  const made = ["Vault", "Work/Acme", "Work/Shop", ...(there ? folders : [])]
  const records: Record<string, object> = {
    "Work/Acme": { names: ["BD"], organization: "Beta Club" },
    ...(there && { "Vault/Merger": CARD, "Vault/Other": { organization: "Secret Holdings" } }),
  }
  const built = await cardDesk(areas, made, records)
  if (there && audience === "restricted") await putCard(built.root, "Vault/stray.txt", "x")
  return built
}

const CALLS: Record<string, unknown>[] = [
  { method: "list" },
  { method: "list", status: "all" },
  { method: "list", status: "ended" },
  { method: "list", limit: 1 },
  { method: "list", organization: "beta club" },
  { method: "list", organization: "Secret Holdings" },
  { method: "list", organization: "Gone" },
  ...["Merger", "Vault/Merger", "Big Deal", "BD", "Shop", "BETA CLUB", "Secret Holdings", "Acme"].map((project) => ({
    method: "view",
    project,
  })),
]

/** All that a caller is told, but where the desk lies and what was left out. */
async function answers(file: string, { method, ...args }: Record<string, unknown>) {
  const call = method === "list" ? list(file, args) : view(file, args.project as string)
  try {
    const { root: _root, left_out: _leftOut, ...told } = await call
    return JSON.stringify(told)
  } catch {
    return JSON.stringify(await refusal(call))
  }
}

describe.each(HIDDEN)("$kind", (hidden) => {
  test("is told by neither method from what nobody has, but for left_out", async () => {
    const with_ = await desk(hidden, true)
    const without = await desk(hidden, false)
    for (const args of CALLS) expect(await answers(with_.file, args)).toBe(await answers(without.file, args))
    expect((await list(with_.file)).left_out).toEqual(["Vault"])
  })
})
