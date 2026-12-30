import { z } from "zod"
import { ToolError } from "../errors"
import { countSchema, nextCursorField } from "../items/fields"
import { byName, orderBy } from "../items/rows"
import { leftOut, openDesk } from "../layout/desk"
import { compareNames } from "../layout/names"
import { pageRequest } from "../page"
import { spokenKey } from "../records/names"
import { addressText, repositoryAddress, type RepositoryAddress } from "../repositories/address"
import type { ToolContext } from "../tool"
import { projectsNamed } from "./find"
import { brokenRecords, knownProjects, recordOf, sortedByPath, type KnownProject, type KnownProjects } from "./known"
import { organizationsOf } from "./organizations"
import { PROJECT_STATUSES } from "./record"
import { projectsWith } from "./repositories"
import { projectSchema, showProject } from "./shown"
import { MAX_LISTED_RECORDS, unreadNote } from "./unread"

export const STATUS_FILTERS = [...PROJECT_STATUSES, "all"] as const

const MAX_SHARED_NAMES = 50

const MAX_LISTED_ORGANIZATIONS = 100

type ListArgs = {
  status?: (typeof STATUS_FILTERS)[number]
  organization?: string
  repository?: string
  limit?: number
  cursor?: string
}

const sharedNameSchema = z.object({ name: z.string(), projects: z.array(z.string()) })

/** What `list` gives beside what both methods do. */
export const listShape = {
  records_folder: z
    .string()
    .optional()
    .describe(
      "The folder with the records, from the desk's root; absent where the layout names none, and no project has a record then.",
    ),
  projects: z.array(projectSchema).optional().describe("list: the projects of this page."),
  projects_total: countSchema.optional().describe("list: how many projects matched."),
  ended_total: countSchema
    .optional()
    .describe("list: how many were left out because they have ended; there whenever status is not given."),
  shared_names: z
    .array(sharedNameSchema)
    .optional()
    .describe("list: names that several projects have, one of those that matched among them, the first ones by name."),
  shared_names_total: countSchema.optional().describe("list: how many such names there are."),
  not_records: z
    .array(z.string())
    .optional()
    .describe("list: folders of records in which something lies that is no record, such as a file in the wrong place."),
  unread_records: z
    .array(z.string())
    .optional()
    .describe(
      "list: broken records, by their files, whatever was asked for: which names and which organization their projects have is not known.",
    ),
  unread_records_total: countSchema.optional().describe("list: how many records are broken."),
  unread: z
    .array(z.string())
    .optional()
    .describe("list: areas that cannot be listed, and folders of records that cannot be read."),
  left_out: z.array(z.string()).optional().describe("list: the areas with something closed to this harness."),
  cursor: nextCursorField,
}

/** The projects whose records give an organization, refused where no project that the caller sees does. */
function belongingTo({ projects, unread }: KnownProjects, organization: string): KnownProject[] {
  const key = spokenKey(organization)
  const organizations = organizationsOf(projects)
  if (!organizations.has(key)) {
    const names = [...organizations.values()].sort(compareNames)
    const note = unreadNote([...brokenRecords(projects), ...unread], "organization")
    const message = `No project that this caller may see belongs to "${organization}".${note.message}`
    throw new ToolError("not_found", message, {
      details: {
        reason: "unknown_organization",
        organizations: names.slice(0, MAX_LISTED_ORGANIZATIONS),
        organizations_total: names.length,
        ...note.details,
      },
    })
  }
  return projects.filter((project) => {
    const own = recordOf(project)?.organization
    return own !== undefined && spokenKey(own) === key
  })
}

/** The address that is asked for. A refusal quotes nothing of the text, which can hold a password. */
function askedAddress(repository: string | undefined): RepositoryAddress | undefined {
  if (repository === undefined) return undefined
  const address = repositoryAddress(repository)
  if (address !== undefined) return address
  throw new ToolError(
    "invalid_argument",
    "repository is no address of a repository. Give one such as github.com/acme/shop, or the URL of its remote.",
  )
}

/** Those of `projects` that a repository belongs to, which is told among all that are known. */
function withRepository(
  { projects: all }: KnownProjects,
  projects: readonly KnownProject[],
  address: RepositoryAddress,
): KnownProject[] {
  const claiming = new Set(projectsWith(all, address))
  return projects.filter((project) => claiming.has(project))
}

/**
 * The names that lead to several of these projects, one of `matched` among
 * them, each with its first spelling that does.
 */
function sharedNames(projects: readonly KnownProject[], matched: ReadonlySet<KnownProject>) {
  const spellings = new Map<string, { owners: Set<KnownProject>; names: Set<string> }>()
  for (const project of sortedByPath(projects)) {
    for (const name of [project.name, ...(recordOf(project)?.names ?? [])]) {
      const key = spokenKey(name)
      const entry = spellings.get(key) ?? { owners: new Set(), names: new Set() }
      entry.owners.add(project)
      entry.names.add(name)
      spellings.set(key, entry)
    }
  }
  const shared: z.infer<typeof sharedNameSchema>[] = []
  for (const { owners, names } of spellings.values()) {
    for (const name of names) {
      // A recorded name with a "/" can also mean a name below an area, which is another key.
      if (owners.size < 2 && !name.includes("/")) continue
      const meant = projectsNamed(projects, name)
      if (meant.length < 2 || !meant.some((project) => matched.has(project))) continue
      shared.push({ name, projects: sortedByPath(meant).map(({ path }) => path) })
      break
    }
  }
  return shared.sort((a, b) => compareNames(a.name, b.name))
}

function listedBeside({ projects, areas, unread, strayIn }: KnownProjects, matched: ReadonlySet<KnownProject>) {
  const shared = sharedNames(projects, matched)
  const unlisted = areas.filter(({ unreadable }) => unreadable).map(({ area }) => area.name)
  const notRead = [...unlisted, ...unread]
  const broken = brokenRecords(projects)
  return {
    ...(shared.length > 0 && {
      shared_names: shared.slice(0, MAX_SHARED_NAMES),
      shared_names_total: shared.length,
    }),
    ...(broken.length > 0 && {
      unread_records: broken.slice(0, MAX_LISTED_RECORDS),
      unread_records_total: broken.length,
    }),
    ...(strayIn.length > 0 && { not_records: [...strayIn] }),
    ...(notRead.length > 0 && { unread: notRead }),
  }
}

export async function listRecordedProjects(args: ListArgs, ctx: ToolContext, initCommand: string) {
  const { status, organization, limit, cursor } = args
  const wanted = status ?? "active"
  const asked = askedAddress(args.repository)
  // Spellings of one repository are one query.
  const repository = asked && addressText(asked).toLowerCase()
  const query = { read: "projects", method: "list", status: wanted, organization, repository }
  const pageOf = pageRequest(query, { limit, cursor })
  const desk = await openDesk(ctx, initCommand)
  const known = await knownProjects(desk, ctx.signal)
  const organized = organization === undefined ? known.projects : belongingTo(known, organization)
  const belonging = asked ? withRepository(known, organized, asked) : organized
  const isEnded = (project: KnownProject) => recordOf(project)?.status === "ended"
  const matched = belonging.filter((project) => wanted === "all" || isEnded(project) === (wanted === "ended"))
  const rows = matched.map(showProject)
  const page = pageOf(
    rows,
    orderBy((row) => row.path, byName),
  )
  const records = desk.layout.folders.records
  return {
    root: desk.layout.root,
    ...(records !== undefined && { records_folder: records }),
    projects: page.rows,
    projects_total: rows.length,
    ...(status === undefined && { ended_total: belonging.filter(isEnded).length }),
    ...listedBeside(known, new Set(matched)),
    left_out: leftOut(desk, known.areas, []),
    ...(page.cursor !== undefined && { cursor: page.cursor }),
  }
}
