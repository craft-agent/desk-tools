import { z } from "zod"
import { countSchema, daysThatApply } from "../items/fields"
import { itemSpellings, noPermission } from "../items/places"
import { measure, READ_LIMITS, walkBudget, type Measure } from "../items/walk"
import { AUDIENCE_SEEN_BY } from "../layout/audience"
import { deskChanged } from "../layout/desk"
import { isDenied } from "../layout/folders"
import { audienceSchema } from "../layout/schema"
import { defineTool, StepErrors, type ToolContext, type ToolSpec } from "../tool"
import { describeDraft, draftSchema, resultShape } from "./draft"
import { handedGuideSchema, handedGuides } from "./handover"
import { checkWritable, jobPlace, openedDraft, plannedDraft, type JobDraft, type JobPlace } from "./job"
import { MAX_JOB_NAME_LENGTH } from "./name"
import { describeOpening } from "./prompt"

const DESCRIPTION = [
  "Open the draft of a job: the one folder in which everything made on the way lies.",
  "The same name gives the same folder, whatever day the job started; where there is none yet, a folder named for today and the job is made, and nothing that is there changes.",
  "When you go on with a job whose name you are not sure of, list the drafts first; where the folder holds nothing yet, other_drafts names those that started last in this place, one of which can be that of the job under another name.",
  "When the folder that comes back is that of another job, which started and idle_days can tell, call again with another name.",
  "Give project, or no_project: true when no single project owns the job; an unknown one is refused, never made.",
  "Call it before the first file of a job.",
  "guides holds the person's instructions for this place, in the order root, area, project: follow them for the whole job, and where two differ, the later one.",
  "One with a state in place of its text was not handed over: read it yourself when it is too_long, and tell the person of one that is refused or unreadable.",
  "audience and seen_by say who may see what lies here, the name of the project included: ask the person before anything of it goes further.",
].join(" ")

/** The most other drafts a result names beside a folder that holds nothing yet. */
const MAX_OTHER_DRAFTS = 10

/** What a result says of a folder that was there already. */
const foundSchema = draftSchema
  .pick({
    started: true,
    idle_days: true,
    bytes: true,
    files: true,
    idle: true,
    holds_instructions: true,
    incomplete: true,
  })
  .extend({
    idle: draftSchema.shape.idle.describe(
      "It has been without a change for as many days as the person set for idle drafts.",
    ),
  })
  .partial()

const outputSchema = z.object({
  root: resultShape.root,
  path: draftSchema.shape.path,
  project: draftSchema.shape.project,
  created: z
    .boolean()
    .describe(
      "Whether this call made the folder. When it was there, started, idle_days, bytes and files say what it is.",
    ),
  ...foundSchema.shape,
  other_drafts: z
    .array(z.string())
    .optional()
    .describe(
      "The other drafts of this place that started last, by the names of their folders, there when this one holds nothing yet: the job may have one under another name, which is the part after the day.",
    ),
  other_drafts_total: countSchema.optional().describe("How many other drafts there are in this place."),
  audience: audienceSchema.describe("Who may see what lies here, the name of the project included."),
  seen_by: z.string().describe("Who that audience is."),
  guides: z
    .array(handedGuideSchema)
    .describe(
      "The person's instructions for this place, in the order root, area, project; where two differ, the later one holds.",
    ),
  errors: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      "What failed after the folder was made, by step. With guides in it the instructions are missing here, not absent: call again before you start.",
    ),
})

async function measureThere({ desk }: JobPlace, entry: JobDraft, signal: AbortSignal | undefined): Promise<Measure> {
  let measured: Measure | undefined
  try {
    const options = { signal, spellings: itemSpellings(desk.layout, entry.path) }
    measured = await measure(entry.at, walkBudget(READ_LIMITS), options)
  } catch (error) {
    if (isDenied(error)) throw noPermission(entry.path)
    throw error
  }
  if (measured === undefined) throw deskChanged()
  return measured
}

/** The facts of a folder that was there already. */
async function foundFacts(
  place: JobPlace,
  entry: JobDraft,
  now: number,
  { options, signal }: Pick<ToolContext, "options" | "signal">,
): Promise<z.infer<typeof foundSchema>> {
  const measured = await measureThere(place, entry, signal)
  const idleAfter = daysThatApply(undefined, options, "draft_idle_days")
  const { path, project, kind, misnamed, ...facts } = describeDraft(entry, measured, now, idleAfter)
  return facts
}

/**
 * The tool that opens the draft of a job. `initCommand` is the command that
 * makes a layout, as a person types it, which a refusal for the layout names.
 */
export function draftEnsureTool(initCommand: string): ToolSpec {
  return defineTool({
    id: "desk_draft_ensure",
    title: "Open a draft",
    intent: "About to open the draft of a job",
    description: DESCRIPTION,
    toolset: "work",
    class: "idempotent",
    input: z.strictObject({
      name: z
        .string()
        .describe(
          `The job's short name, the part after the day in the name of its folder: lowercase letters and digits with single hyphens between them, at most ${MAX_JOB_NAME_LENGTH} characters. Name the work, never a person or a customer, since everybody who sees the place sees it.`,
        ),
      project: z
        .string()
        .optional()
        .describe(
          "The project that owns the job, with its area in front where two areas have it. Give it or no_project.",
        ),
      no_project: z
        .boolean()
        .optional()
        .describe(
          "true when no single project owns the job, so that its draft lies at the desk's root. Give it or project.",
        ),
    }),
    output: outputSchema,
    async gate(args, ctx) {
      const place = await jobPlace(args, ctx, initCommand)
      if ((await plannedDraft(place, args.name, new Date())).isNew) await checkWritable(place)
    },
    async targets(args, ctx) {
      return [(await jobPlace(args, ctx, initCommand)).folder.at]
    },
    async describe(args, ctx) {
      const place = await jobPlace(args, ctx, initCommand)
      return describeOpening(place, await plannedDraft(place, args.name, new Date()))
    },
    async execute(args, ctx) {
      const place = await jobPlace(args, ctx, initCommand)
      const now = new Date()
      const { entry, isNew, others } = await openedDraft(place, args.name, now)
      const steps = new StepErrors()
      const guides = isNew
        ? await steps.record("guides", () => handedGuides(place, ctx.signal))
        : await handedGuides(place, ctx.signal)
      const facts = isNew ? undefined : await foundFacts(place, entry, now.getTime(), ctx)
      const holdsNothing = facts === undefined || (facts.files === 0 && !facts.incomplete)
      return {
        root: place.desk.layout.root,
        path: entry.path,
        project: entry.project,
        created: isNew,
        ...facts,
        ...(holdsNothing && {
          other_drafts: others.slice(0, MAX_OTHER_DRAFTS).map(({ name }) => name),
          other_drafts_total: others.length,
        }),
        audience: place.audience,
        seen_by: AUDIENCE_SEEN_BY[place.audience],
        guides: guides ?? [],
        ...(steps.any && { errors: steps.errors }),
      }
    },
  })
}
