import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { deskOf } from "../core/layout/load.testing"
import { put } from "../core/writes/writes.testing"

/**
 * A desk and two items whose promotion has every fact and mark: a file that
 * reaches a wider audience and replaces another, and a folder with instructions
 * and a link that is cut, which needs new folders.
 */
export async function promotionDesk(name = "prices.csv", kept = name) {
  const projects = [{ name: "Acme", audience: "shared" }]
  const areas = [{ name: "Projects", form: { kept: ["docs", "assets"] }, projects }]
  const { root, file } = await deskOf(areas, ["Projects/Acme/docs", "Projects/Ledger"])
  const shots = "Projects/Acme/drafts/site/shots"
  await put(root, `drafts/site/${name}`, "a,b")
  await put(root, `Projects/Acme/docs/${kept}`, "old")
  await put(root, `${shots}/AGENTS.md`, "a".repeat(1200))
  await symlink("../../x", join(root, shots, "out"))
  const items = [
    {
      from: `drafts/site/${name}`,
      to: `Projects/Acme/docs/${kept}`,
      replace: true as const,
      wider_audience: "shared",
    },
    { from: shots, to: "Projects/Acme/assets/2026/shots", instruction_files: true as const },
  ]
  return { root, file, items }
}
