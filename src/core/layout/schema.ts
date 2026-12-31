import { z } from "zod"
import { withoutSecondFaults } from "../schema-issues"
import { AUDIENCES } from "./audience"
import { areaNameAt, layoutProblem, type LayoutProblem } from "./problems"

export const audienceSchema = z.enum(AUDIENCES)

export const MAX_CLONE_PLACES = 20

const formSchema = z.strictObject({
  kept: z.array(z.string()).optional(),
  required: z.array(z.string()).optional(),
  other: z.array(z.string()).optional(),
})

const projectSchema = z.strictObject({
  name: z.string(),
  audience: audienceSchema.optional(),
  folder: z.literal("none").optional(),
  form: z.union([z.literal("free"), formSchema], { error: 'Invalid input: expected "free" or an object' }).optional(),
})

const areaSchema = z.strictObject({
  name: z.string(),
  audience: audienceSchema.optional(),
  form: formSchema.optional(),
  projects: z.array(projectSchema).optional(),
})

const markedFolderSchema = z.strictObject({ folder: z.string(), audience: audienceSchema.optional() })

/**
 * The shape of the layout file. What a name or the root may be is checked
 * apart from it, so that each gets a problem of its own kind, and so is the
 * version.
 */
export const layoutFileSchema = z.strictObject({
  /** For a person's editor; nothing reads it. First, so that a file written from a parsed one keeps it first. */
  $schema: z.string().optional(),
  version: z.number(),
  root: z.string(),
  drafts: markedFolderSchema,
  inbox: markedFolderSchema,
  trash: z.strictObject({ folder: z.string() }),
  records: z.strictObject({ folder: z.string() }).optional(),
  people: z.strictObject({ folder: z.string() }).optional(),
  clones: z.array(z.string()).max(MAX_CLONE_PLACES).optional(),
  clone_links: z.strictObject({ folder: z.string() }).optional(),
  guide: z.string().optional(),
  form: formSchema.optional(),
  areas: z.array(areaSchema),
})

export type LayoutFile = z.output<typeof layoutFileSchema>

/**
 * A union that failed hides what its object member says, an unknown key among
 * it; this gives those issues in its place when the value was an object.
 */
function unfolded(issue: z.core.$ZodIssue): z.core.$ZodIssue[] {
  if (issue.code !== "invalid_union") return [issue]
  const ofAnotherType = (inner: z.core.$ZodIssue) =>
    inner.path.length === 0 && (inner.code === "invalid_type" || inner.code === "invalid_value")
  const member = issue.errors.find((issues) => !issues.some(ofAnotherType))
  if (member === undefined) return [issue]
  return member.flatMap((inner) => unfolded({ ...inner, path: [...issue.path, ...inner.path] }))
}

/** The problems of a file that does not have the shape, one for each unknown key. */
export function schemaProblems(error: z.ZodError, value: unknown): LayoutProblem[] {
  return withoutSecondFaults(error.issues.flatMap(unfolded)).flatMap((issue) => {
    const area = areaNameAt(value, issue.path)
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) =>
        layoutProblem("unknown_key", [...issue.path, key], `The format has no key "${key}".`, area),
      )
    }
    return [layoutProblem("wrong_value", issue.path, `${issue.message}.`, area)]
  })
}
