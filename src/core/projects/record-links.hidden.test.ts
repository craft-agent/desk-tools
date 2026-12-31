import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cloneOf, linksDesk } from "../links/links.testing"
import { describeCall, edit } from "./edit.testing"
import { describeCall as describeEnsure, ensure } from "./ensure.testing"

afterEach(removeTemporaryFolders)

/**
 * What a run of calls says where `Acme` gets and loses a repository that a
 * restricted project names too, or where there is no such project.
 */
async function said(hidden: string[] | undefined) {
  const records = {
    "Projects/Acme": ["github.com/acme"],
    "Projects/Beta": [],
    ...(hidden && { "Projects/Merger": hidden }),
  }
  const entries = hidden ? [{ name: "Merger", audience: "restricted" }] : []
  const { root, file, code } = await linksDesk(records, { areas: [{ name: "Projects", projects: entries }] })
  for (const name of ["shop", "web"]) await cloneOf(code, name, `acme/${name}`)
  const calls = [
    { project: "Acme", add_repositories: ["github.com/acme/web"] },
    { project: "Beta", add_repositories: ["github.com/acme/shop"] },
    { project: "Beta", remove_repositories: ["github.com/acme/shop"] },
    { project: "Acme", remove_repositories: ["github.com/acme/web"] },
    { project: "Acme", remove_repositories: ["github.com/acme"] },
  ]
  const answers = []
  for (const args of calls) {
    const described = await describeCall(file, args)
    const { replaced, ...result } = await edit(file, args)
    answers.push({ described: { ...described, pins: undefined }, result })
  }
  const made = { area: "Projects", name: "Gamma", repositories: ["github.com/acme"] }
  answers.push({
    described: { ...(await describeEnsure(file, made)), pins: undefined },
    result: await ensure(file, made),
  })
  return JSON.stringify(answers).replaceAll(code, "<code>").replaceAll(root, "<root>")
}

describe("a project that is closed to the caller", () => {
  test.each([
    ["names a repository more exactly", ["github.com/acme/shop"]],
    ["names the owner as well", ["github.com/acme"]],
  ])("is told by nothing where it %s", async (_, repositories) => {
    const [with_, without] = [await said(repositories), await said(undefined)]
    expect(with_).not.toContain("Merger")
    expect(with_).toBe(without)
    expect(without).toContain('"links"')
  })
})
