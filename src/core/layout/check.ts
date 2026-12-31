import { isRecord } from "../describe"
import { DEFAULT_AUDIENCE, type Audience } from "./audience"
import { isDotName, isPlainName, nameKey } from "./names"
import { layoutProblem, wherePath, type LayoutProblem } from "./problems"
import type { LayoutFile } from "./schema"

/** The only version of the layout format that is read. */
export const LAYOUT_VERSION = 1
const DEFAULT_GUIDE = "AGENTS.md"

/**
 * What a project needs and may hold. `free` says that nothing is held against
 * it: it keeps a form of its own, or the layout gives none.
 */
export type ProjectForm = {
  kept: readonly string[]
  required: readonly string[]
  other: readonly string[]
  free: boolean
}

/** Where no form is given, nothing is named as kept, and all that a project holds would else look out of place. */
const NO_FORM: ProjectForm = { kept: [], required: [], other: [], free: true }
/** The keys of a form whose items are names of their own; `required` only picks among them. */
const NAMING_KEYS = ["kept", "other"] as const

type DeclaredForm = NonNullable<LayoutFile["form"]> | "free" | undefined

/** The folder and file names that a form's items must leave free in a project. */
type ReservedNames = readonly string[]

/** A name in the file, where it stands and in which area. */
type Named = { name: string; path: readonly PropertyKey[]; area?: string }

export type CheckedProject = { name: string; audience: Audience; form: ProjectForm }

/** A project that the file names; `folder` is there where it says that the project may be without one. */
export type CheckedEntry = CheckedProject & { folder?: "none" }

export type CheckedArea = CheckedProject & { projects: readonly CheckedEntry[] }

/** What a file of the right shape says once marks and forms are inherited, and what is wrong with it. */
export type CheckedLayout = {
  problems: LayoutProblem[]
  guide: string
  audiences: { drafts: Audience; inbox: Audience }
  areas: readonly CheckedArea[]
}

/**
 * The problem of a value that states a version other than the one read here.
 * It is asked before the shape, since another version may well have another.
 */
export function versionProblem(value: unknown): LayoutProblem | undefined {
  if (!isRecord(value) || typeof value.version !== "number" || value.version === LAYOUT_VERSION) return undefined
  return layoutProblem("unknown_version", ["version"], `Only version ${LAYOUT_VERSION} is read.`)
}

function badNames(names: readonly Named[]): LayoutProblem[] {
  return names
    .filter(({ name }) => !isPlainName(name))
    .map(({ name, path, area }) =>
      layoutProblem("bad_name", path, `${JSON.stringify(name)} is no name for a folder or a file.`, area),
    )
}

function projectNameProblems(named: Named): LayoutProblem[] {
  if (!isDotName(named.name)) return badNames([named])
  const detail = "A folder whose name starts with a dot is no project."
  return [layoutProblem("bad_name", named.path, detail, named.area)]
}

function sameNames(names: readonly Named[]): LayoutProblem[] {
  const taken = new Map<string, Named>()
  return names.flatMap(({ name, path, area }) => {
    const first = taken.get(nameKey(name))
    if (first === undefined) {
      taken.set(nameKey(name), { name, path })
      return []
    }
    return [layoutProblem("same_name", path, `"${name}" is also the name at ${wherePath(first.path)}.`, area)]
  })
}

/**
 * What is wrong with the folder for links to clones, but for a form that has
 * an item of its name. `inProject` are the other names that every project
 * holds; at the desk's root the name is free for another folder.
 */
function cloneLinksProblems({ clone_links, clones }: LayoutFile, inProject: readonly Named[]): LayoutProblem[] {
  if (clone_links === undefined) return []
  const own: Named = { name: clone_links.folder, path: ["clone_links", "folder"] }
  const meant = inProject.find(({ name }) => nameKey(name) === nameKey(own.name))
  const problems = [...badNames([own]), ...(meant ? sameNames([meant, own]) : [])]
  if (!clones?.length) {
    const detail = "There are links only to clones, and clones names no folder for these."
    problems.push(layoutProblem("wrong_value", ["clone_links"], detail))
  }
  return problems
}

/** A form over the one it inherits: each key it gives replaces that key, and `"free"` changes none. */
function effectiveForm(base: ProjectForm, declared: DeclaredForm): ProjectForm {
  if (declared === undefined) return base
  if (declared === "free") return { ...base, free: true }
  return {
    kept: declared.kept ?? base.kept,
    required: declared.required ?? base.required,
    other: declared.other ?? base.other,
    free: false,
  }
}

/**
 * What cannot hold in a project of this form: an item under the name of
 * another thing, or a required folder that is not kept. Reserved names that
 * meet each other are a problem of the root, not of a form.
 */
function formConflicts(
  form: ProjectForm,
  reserved: ReservedNames,
  guide: string,
  path: readonly PropertyKey[],
  area: string | undefined,
): LayoutProblem[] {
  const seen = new Set(reserved.map(nameKey))
  const twice = [...form.kept, ...form.other].filter((name) => {
    const key = nameKey(name)
    if (seen.has(key)) return true
    seen.add(key)
    return false
  })
  const kept = new Set([...form.kept, guide].map(nameKey))
  return [
    ...twice.map((name) => layoutProblem("bad_form", path, `"${name}" is the name of two things in a project.`, area)),
    ...form.required
      .filter((name) => !kept.has(nameKey(name)))
      .map((name) => layoutProblem("bad_form", path, `"${name}" is required but is no kept folder.`, area)),
  ]
}

/**
 * The names and forms of a parsed file judged, with every mark and form
 * resolved. A file of another version is not judged any further.
 */
export function checkLayout(file: LayoutFile): CheckedLayout {
  const guide = file.guide ?? DEFAULT_GUIDE
  const audiences = {
    drafts: file.drafts.audience ?? DEFAULT_AUDIENCE,
    inbox: file.inbox.audience ?? DEFAULT_AUDIENCE,
  }
  const version = versionProblem(file)
  if (version !== undefined) return { problems: [version], guide, audiences, areas: [] }

  const rootNames: Named[] = [
    { name: file.drafts.folder, path: ["drafts", "folder"] },
    { name: file.inbox.folder, path: ["inbox", "folder"] },
    { name: file.trash.folder, path: ["trash", "folder"] },
    ...(file.records ? [{ name: file.records.folder, path: ["records", "folder"] }] : []),
    ...(file.people ? [{ name: file.people.folder, path: ["people", "folder"] }] : []),
    { name: guide, path: ["guide"] },
    ...file.areas.map(({ name }, at) => ({ name, path: ["areas", at, "name"], area: name })),
  ]
  const inProject: Named[] = [
    { name: file.drafts.folder, path: ["drafts", "folder"] },
    { name: file.trash.folder, path: ["trash", "folder"] },
    { name: guide, path: ["guide"] },
  ]
  // Lists, joined at the end: a long one spread into `push` overflows the call stack.
  const problems = [badNames(rootNames), sameNames(rootNames), cloneLinksProblems(file, inProject)]
  const reserved: ReservedNames = [
    ...inProject.map(({ name }) => name),
    ...(file.clone_links ? [file.clone_links.folder] : []),
  ]

  function judgedForm(
    base: ProjectForm,
    declared: DeclaredForm,
    path: readonly PropertyKey[],
    area?: string,
  ): ProjectForm {
    const form = effectiveForm(base, declared)
    if (declared === undefined || declared === "free") return form
    const items = NAMING_KEYS.flatMap((key) =>
      (declared[key] ?? []).map((name, at) => ({ name, path: [...path, key, at], area })),
    )
    problems.push(badNames(items), formConflicts(form, reserved, guide, path, area))
    return form
  }

  const deskForm = judgedForm(NO_FORM, file.form, ["form"])
  const areas = file.areas.map((area, at) => {
    const audience = area.audience ?? DEFAULT_AUDIENCE
    const form = judgedForm(deskForm, area.form, ["areas", at, "form"], area.name)
    const projects = (area.projects ?? []).map((project, index) => {
      const path = ["areas", at, "projects", index]
      problems.push(projectNameProblems({ name: project.name, path: [...path, "name"], area: area.name }))
      return {
        name: project.name,
        audience: project.audience ?? audience,
        form: judgedForm(form, project.form, [...path, "form"], area.name),
        ...(project.folder && { folder: project.folder }),
      }
    })
    return { name: area.name, audience, form, projects }
  })
  return { problems: problems.flat(), guide, audiences, areas }
}
