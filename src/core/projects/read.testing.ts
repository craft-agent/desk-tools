import { readCalls } from "../items/read.testing"
import { INIT_COMMAND } from "../layout/load.testing"
import type { ToolOptions } from "../tool"
import { cardDesk } from "./known.testing"
import { projectReadTool } from "./read"

export const tool = projectReadTool(INIT_COMMAND)

export const { call, list } = readCalls(tool)

export const view = (file: string, project: string, options: ToolOptions = {}) =>
  call(file, { method: "view", project }, options)

export const listedPaths = (result: Record<string, any>): string[] => result.projects.map(({ path }: any) => path)

export const ACME = {
  names: ["Acme Garden Shop", "AGS"],
  summary: "The shop of a maker of garden tools.",
  status: "active",
  organization: "Acme Holdings",
  links: [{ title: "The shop", url: "https://shop.acme.example/" }, { url: "https://status.acme.example/" }],
}

/** The paths of all the projects of `shopDesk`. */
export const SHOP_PATHS = ["Projects/Acme", "Projects/Ledger", "Projects/OldShop", "Projects/Shed", "Work/Garden"]

/**
 * `Acme` with a full record, `Ledger` without one, `OldShop` ended and without a
 * folder, `Shed` with a broken record, and `Garden` in another area.
 */
export function shopDesk() {
  return cardDesk(
    [{ name: "Projects", projects: [{ name: "OldShop", folder: "none" }] }, { name: "Work" }],
    ["Projects/Acme", "Projects/Ledger", "Projects/Shed", "Work/Garden"],
    {
      "Projects/Acme": { ...ACME, colour: "green" },
      "Projects/OldShop": { status: "ended", organization: "ACME  holdings", names: ["The Old One"] },
      "Projects/Shed": "{",
      "Work/Garden": { organization: "Beta Club" },
    },
  )
}
