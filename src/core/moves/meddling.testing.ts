import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, sep } from "node:path"
import type { Lie } from "./failures"
import { isAmong, isInTrash, removeDesk, thingsAt, unrecorded, watched, type Coming, type Thing } from "./moves.testing"
import { arrived, isBlind, liesAt, lostText, misnamed, type Case, type Result, type Trial } from "./trials.testing"

/** What lay at a name a program took, and what of it had no other name anywhere on the desk or in a box. */
type Taken = { path: string; things: Thing[]; lone: Thing[] }

/** What another program did: what it saved, what it took a name from, and what it moved away. */
type Deed = { gave: { thing: Thing; path: string }[]; took: Taken; moved: Thing[] }

/** A deed with the operation it came before, and the one before that. */
type Done = Deed & { coming: Coming; before: Coming | undefined }

type Act = (trial: Trial, number: number) => Promise<Partial<Deed> | undefined>

const saved = async (path: string) => [{ path, thing: (await thingsAt(path)).at(-1)! }]

async function took({ root }: Trial, path: string): Promise<Taken> {
  const things = await thingsAt(path)
  // A folder, and a file with one link, has no other name. A link made anew is another one, found by its target.
  const desk = things.some((thing) => thing.kind === "link") ? await thingsAt(root) : []
  const others = desk.filter((thing) => thing.path !== path && !thing.path.startsWith(path + sep))
  const alone = (thing: Thing) =>
    thing.kind === "link" ? !isAmong(others, thing) : thing.kind === "folder" || thing.links === 1
  return { path, things, lone: things.filter(alone) }
}

const elsewhere = (trial: Trial, number: number) => join(trial.root, "elsewhere", String(number))

/** Saves as an editor does: beside, and then by a rename over the name. */
const savesOver =
  (path: (trial: Trial) => string | undefined): Act =>
  async (trial, number) => {
    const name = path(trial)
    if (!name) return
    const beside = elsewhere(trial, number)
    await writeFile(beside, `saved over, ${number}`)
    const before = await took(trial, name)
    await rename(beside, name)
    return { took: before, gave: await saved(name) }
  }

const writesAnew =
  (path: (trial: Trial) => string | undefined): Act =>
  async (trial, number) => {
    const name = path(trial)
    if (!name) return
    const before = await took(trial, name)
    await rm(name, { recursive: true, force: true })
    await writeFile(name, `written anew, ${number}`, { flag: "wx" })
    return { took: before, gave: await saved(name) }
  }

const makes =
  (make: (path: string) => Promise<unknown>): Act =>
  async ({ to }) => {
    if (!to || (await thingsAt(to)).length > 0) return
    await make(to)
    const things = await thingsAt(to)
    // An empty folder holds nothing that could be lost, and a rename of a folder replaces it.
    const empty = things.length === 1 && things[0]!.kind === "folder"
    return { gave: empty ? [] : [{ path: things.at(-1)!.path, thing: things.at(-1)! }] }
  }

const oldName = (trial: Trial) => trial.at
const takenDestination = (trial: Trial) => (trial.over.length > 0 ? trial.to : undefined)

export const ACTS: Record<string, Act> = {
  "saves over the old name": savesOver(oldName),
  "writes the old name anew": writesAnew(oldName),
  "makes a file at the new name": makes((path) => writeFile(path, "made at the new name", { flag: "wx" })),
  "makes an empty folder at the new name": makes((path) => mkdir(path)),
  "makes a folder with a file at the new name": makes(async (path) => {
    await mkdir(path)
    await writeFile(join(path, "inner"), "made inside the new name")
  }),
  "deletes the item": async (trial) => {
    const before = await took(trial, trial.at)
    if (before.things.length === 0) return
    await rm(trial.at, { recursive: true })
    return { took: before }
  },
  "moves the item elsewhere": async (trial, number) => {
    const things = await thingsAt(trial.at)
    if (things.length === 0) return
    await rename(trial.at, elsewhere(trial, number))
    return { moved: things }
  },
  "saves over the destination": savesOver(takenDestination),
  "writes the destination anew": writesAnew(takenDestination),
}

/**
 * Whether a program's own deed accounts for a thing that is nowhere: it removed
 * or saved over a name that was the only one the thing had, no call having made
 * a further one, or it did so between the look that found the thing there and
 * the removal of the copy that the look was for, which nothing can close. That
 * name is the new one, or the old one where the move put the thing back there:
 * while a failed move is taken back, as the program's own newer file, or as the
 * item once the program had taken it from the new name.
 */
function isGivenUp(thing: Thing, deeds: Done[], { trial, error, deeds: all }: Meddled): boolean {
  const saved = all.some(({ gave }) => gave.some((given) => isAmong([given.thing], thing)))
  const takenOn = all.some(({ took }) => took.path === trial.to && isAmong(took.things, thing))
  return deeds.some(({ took: { path, things, lone }, coming, before }) => {
    if (isAmong(lone, thing)) return true
    const removes = coming.op === "unlink" && isInTrash(coming.path)
    const looked = before?.path === path && (before.op === "lstat" || before.op === "readlink")
    const putThere = path === trial.to || (path === trial.at && (error !== undefined || saved || takenOn))
    return removes && looked && putThere && isAmong(things, thing)
  })
}

const read = (path: string) => readFile(path, "utf8").catch(() => undefined)

/** What a move that another program acted on did wrong, if anything. */
async function judge(run: Meddled): Promise<string[]> {
  const { trial, deeds, result, error } = run
  const wrong: string[] = []
  const lies: Lie[] = error?.details?.lies ?? []
  const told = lies.map(({ at }) => join(trial.root, at))
  // Where a name could not be looked at, the message alone names it, and claims nothing about what lies there.
  const unsure = [...(error?.message.matchAll(/lies at "([^"]+)" cannot be told/g) ?? [])]
  const named = [...told, ...unsure.map(([, at]) => join(trial.root, at))]
  const desk = await thingsAt(trial.root)
  const moved = deeds.flatMap((deed) => deed.moved)
  if ((await unrecorded(trial.root)).length > 0) wrong.push("a box holds something without a record")

  for (const path of told) {
    if ((await thingsAt(path)).length === 0) wrong.push(`says a file lies at ${path}, where none does`)
  }
  for (const thing of [...trial.item, ...trial.over]) {
    if (!isAmong(desk, thing) && !isGivenUp(thing, deeds, run)) wrong.push(lostText(thing))
  }
  for (const [index, deed] of deeds.entries()) {
    for (const { thing, path } of deed.gave) {
      const later = deeds.slice(index + 1)
      if (!isAmong(desk, thing)) {
        if (!isGivenUp(thing, later, run)) wrong.push(`lost what was saved as "${thing.content}"`)
        continue
      }
      // What a program takes again from the name it gave it, it no longer has to be told of.
      const again = later.some(({ took }) => took.path === path && isAmong(took.things, thing))
      if (again || isAmong(moved, thing)) continue
      const places = [path, ...(result?.newer ? [join(trial.root, result.newer)] : []), ...named]
      const found = await Promise.all(places.map(read))
      if (!found.includes(thing.content)) wrong.push(`what was saved as "${thing.content}" is not where it is told`)
    }
  }

  const originals = [
    { thing: trial.item[0]!, home: trial.at },
    ...trial.over.slice(0, 1).map((thing) => ({ thing, home: trial.to! })),
  ]
  if (error === undefined) {
    const taken = deeds.some((deed) => deed.took.path === trial.to && isAmong(deed.took.things, trial.item[0]!))
    if (!taken && !(await arrived(trial))) wrong.push("succeeded without the item at its destination")
    if (!taken) wrong.push(...(await misnamed(trial, result!)))
    return wrong
  }
  for (const { thing, home } of originals) {
    if ((await liesAt(home, thing)) || isGivenUp(thing, deeds, run) || isAmong(moved, thing)) continue
    const where = await Promise.all(named.map((path) => liesAt(path, thing)))
    if (!where.includes(true)) wrong.push(`a file moved without a word: ${error.message}`)
  }
  return wrong
}

/** Whether an act can show in a case what no other act does; where not, running it would be for nothing. */
export function canAct(act: string, { move, kind }: Case): boolean {
  const isFolder = kind === "folder" || kind === "empty folder"
  // A rename over a folder fails, and once the folder has gone this is the same as writing the name anew.
  if (act === "saves over the old name") return !isFolder
  if (act.includes("the destination")) return move === "replace" || move === "restore over"
  // A file and a link are refused by whatever lies at the new name alike; only a rename of a folder tells it apart.
  if (act.endsWith("at the new name")) return move !== "discard" && (isFolder || act === "makes a file at the new name")
  return true
}

type Planned = { act: string; nth: number }

/** Whether acting right before this step differs from acting right before the one before it. */
export function isNewMoment({ ops, trial }: Meddled, step: number): boolean {
  // The box that a restore takes from is where the other program acts too.
  const shared = isInTrash(trial.at) ? dirname(dirname(trial.at)) : undefined
  return step === 1 || !isBlind(ops[step - 2]!, trial.root, shared)
}

/**
 * The steps of a case before which an act can do something that it cannot do
 * one step earlier. A run is the same as an undisturbed one up to the step the
 * act comes before, so that one tells what the act will find there.
 */
export async function momentsOf(row: Case): Promise<(act: string) => number[]> {
  const trial = await row.prepare()
  const there: { at: boolean; to: boolean }[] = []
  const ops: Coming[] = []
  const exists = async (path: string | undefined) => path !== undefined && (await thingsAt(path)).length > 0
  const disk = watched(async (coming) => {
    ops.push(coming)
    there.push({ at: await exists(trial.at), to: await exists(trial.to) })
  })
  await trial.run(disk)
  await removeDesk(trial)
  const run = { trial, ops, deeds: [], result: undefined, error: undefined }
  const steps = ops.map((_, index) => index + 1).filter((step) => isNewMoment(run, step))
  return (act) =>
    steps.filter((step) => {
      const { at, to } = there[step - 1]!
      if (act === "deletes the item" || act === "moves the item elsewhere") return at
      return !act.endsWith("at the new name") || !to
    })
}

/** A move as it ended while another program acted on it, with the operations it ran. */
export type Meddled = { trial: Trial; deeds: Done[]; ops: Coming[]; result: Result | undefined; error: any }

/** What was wrong with a run, after which its desk is removed. */
export async function judged(row: Case, plan: Planned[], run: Meddled): Promise<string[]> {
  const wrong = run.deeds.length < plan.length ? [] : await judge(run)
  await removeDesk(run.trial)
  return wrong.map((text) => `${describePlan(row, plan)}: ${text}`)
}

/** Runs a move while a program does each of its acts before the step it is set for. */
export async function meddled(row: Case, plan: Planned[]): Promise<Meddled> {
  const trial = await row.prepare()
  const deeds: Done[] = []
  const ops: Coming[] = []
  const disk = watched(async (coming) => {
    ops.push(coming)
    for (const [number, { act, nth }] of plan.entries()) {
      if (coming.nth !== nth) continue
      // An act that cannot be done at this step, such as a rename over a folder, is none.
      const deed = await ACTS[act]!(trial, number).catch(() => undefined)
      const none = { path: "", things: [], lone: [] }
      if (deed) deeds.push({ gave: [], took: none, moved: [], ...deed, coming, before: ops.at(-2) })
    }
  })
  const [result, error] = await trial.run(disk).then(
    (done) => [done, undefined],
    (failed) => [undefined, failed],
  )
  return { trial, deeds, ops, result, error }
}

const describePlan = (row: Case, plan: Planned[]) =>
  `${row.move} of ${row.kind}, ${plan.map(({ act, nth }) => `${act} before step ${nth}`).join(", ")}`
