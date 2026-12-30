import { basename } from "node:path"
import { hasSystemCode } from "../grant/store"
import { isGone } from "../layout/folders"
import { fromDesk, isHolder, returnedPlace, type Box, type TrashPlace } from "./box"
import type { Disk } from "./disk"
import { codeOf, explain, isTaken, staleError, type Left, type Lie, type Step } from "./failures"
import { holds, isAsFound, isSame, lookAt, type Identity, type Look } from "./identity"

/** A file that a move says it has left at `at`; `file` is missing where the call could not look at it. */
type Claim = Lie & { file?: Identity }

/** One move as it runs: the disk it works on, and what it has had to leave behind, by paths of the disk. */
export type Job = { disk: Disk; shown: (path: string) => string; left: { lies: Claim[]; errors: Left["errors"] } }

/** `newer` is where a file lies that another program saved under the old name while it was being moved. */
export type MoveResult = { newer?: string }

const NANOSECONDS_PER_SECOND = 1e9

export function startJob(disk: Disk, trash: TrashPlace): Job {
  return { disk, shown: (path) => fromDesk(trash, path), left: { lies: [], errors: [] } }
}

/**
 * Records that a file of `path` lies at `at`, both as they are on the disk.
 * Without `file`, whatever is found there counts as it, so that is left out only
 * for a name in a box that the call made.
 */
export function lie({ left }: Job, path: string, at: string, file?: Identity): void {
  left.lies.push({ path, at, file })
}

/** Records that taking a step back failed at `path`, which is as it is on the disk. */
export function failedBack({ left }: Job, path: string, error: unknown): void {
  left.errors.push({ path, code: codeOf(error) })
}

/**
 * What a failed move reports, as the desk names it: the lies whose file is
 * still there, since a later step or another program may have taken it on.
 */
export async function leftBehind({ disk, shown, left }: Job): Promise<Left> {
  const lies = []
  const unknown = []
  for (const { path, at, file } of left.lies) {
    const claim = { path: shown(path), at: shown(at) }
    try {
      const look = await lookAt(disk, at)
      if (look && (!file || holds(look, file))) lies.push(claim)
    } catch (error) {
      unknown.push({ ...claim, code: codeOf(error) })
    }
  }
  return { lies, unknown, errors: left.errors.map(({ path, code }) => ({ path: shown(path), code })) }
}

/** A step of a move, whose failure is given as the refusal it stands for. */
export async function explained(job: Job, step: Step, done: Promise<void>): Promise<void> {
  try {
    await done
  } catch (error) {
    throw await explain(job.disk, job.shown, error, step)
  }
}

/** The name a step gives: `made`, to what is known as `of`; `holding` where the name is no private one of a box. */
type Given = { made: string; of: string; holding?: Identity }

/**
 * Whether a step that answered with an error has been done all the same, as one
 * on a network file system can be: a private name that was empty is full, or a
 * name that was found free holds the item.
 */
async function tookEffect(job: Job, { made, of, holding }: Given): Promise<boolean> {
  try {
    const there = await lookAt(job.disk, made)
    return holding ? holds(there, holding) : there !== undefined
  } catch {
    lie(job, of, made, holding)
    return false
  }
}

/** A step that gives a name, which counts as failed only where the name shows that it was not done. */
export async function stepped(job: Job, done: Promise<void>, given: Given): Promise<void> {
  try {
    await done
  } catch (error) {
    if (!(await tookEffect(job, given))) throw error
  }
}

function setTimes(disk: Disk, path: string, { atime, mtime }: Look): Promise<void> {
  return disk.lutimes(path, Number(atime) / NANOSECONDS_PER_SECOND, Number(mtime) / NANOSECONDS_PER_SECOND)
}

/**
 * Where a file is after it was to be put back: at its new name alone, under
 * both, or where it was.
 */
type Outcome = "back" | "both" | "kept"

/**
 * Moves what lies at `from`, a name of the call's own, to `to`, by a way that
 * replaces nothing. It never fails: what goes wrong is gathered.
 */
export async function putBack(job: Job, from: string, to: string, look: Look): Promise<Outcome> {
  const { disk } = job
  const given = { made: to, of: from, holding: look }
  let named = false
  try {
    if (look.kind === "folder") {
      if (await lookAt(disk, to)) return "kept"
      await stepped(job, disk.rename(from, to), given)
      return "back"
    }
    const isLink = look.kind === "link"
    await stepped(job, isLink ? disk.symlink(look.target!, to) : disk.link(from, to), given)
    named = true
    if (isLink) await setTimes(disk, to, look).catch((error) => failedBack(job, to, error))
    if (!holds(await lookAt(disk, to), look)) return "kept"
    await disk.unlink(from)
    return "back"
  } catch (error) {
    if (!isTaken(error)) failedBack(job, from, error)
    return named ? "both" : "kept"
  }
}

/** Puts what the call took from `to` back there, whatever it is, after a step that failed. */
export async function giveBack(job: Job, from: string, to: string): Promise<void> {
  let look: Look | undefined
  try {
    look = await lookAt(job.disk, from)
    if (look && (await putBack(job, from, to, look)) !== "back") lie(job, to, from, look)
  } catch (error) {
    failedBack(job, from, error)
    lie(job, to, from, look)
  }
}

/** `leftAt` is where the file has been left in the box, for where it is not at its new name alone. */
type PutBackFromItem = { outcome: Outcome; leftAt: string }

/**
 * `putBack` for what lies under `item` of a box. That name is not removed where
 * it lies: it is renamed into a new folder of the box first. Where the file
 * cannot go to `to`, it returns under `item` by the same way, which replaces
 * nothing, or else stays in that folder.
 */
export async function putBackItem(job: Job, box: Box, slot: string, to: string, look: Look): Promise<PutBackFromItem> {
  const { disk } = job
  if (look.kind === "folder") return { outcome: await putBack(job, slot, to, look), leftAt: slot }
  let copy = slot
  try {
    const place = await returnedPlace(disk, box, basename(slot))
    await stepped(job, disk.rename(slot, place), { made: place, of: slot })
    copy = place
  } catch (error) {
    failedBack(job, slot, error)
    return { outcome: "kept", leftAt: slot }
  }
  const outcome = await putBack(job, copy, to, look)
  if (outcome !== "kept") return { outcome, leftAt: copy }
  return { outcome, leftAt: (await putBack(job, copy, slot, look)) === "back" ? slot : copy }
}

/** `giveBack` for what lies under `item` of a box. */
export async function giveBackItem(job: Job, box: Box, slot: string, to: string): Promise<void> {
  let look: Look | undefined
  try {
    look = await lookAt(job.disk, slot)
    if (!look) return
    const { outcome, leftAt } = await putBackItem(job, box, slot, to, look)
    if (outcome !== "back") lie(job, to, leftAt, look)
  } catch (error) {
    failedBack(job, slot, error)
    lie(job, to, slot, look)
  }
}

/** A copy in a box, the names that may prove it can go, and the name it goes back to as the last one. */
type Copy = { copy: string; look: Look; holders: string[]; back: string }

/**
 * The rule by which a copy in a box is removed. A holder is a name that a
 * caller may rely on: a place of the desk, or a name under `item` of a box. It
 * is only given up by a rename into a folder that the call has just made, and
 * the copy there goes only once a look after that rename finds the item under
 * another holder. No number of calls can then remove the last name, since each
 * would have to look before the next one's rename and after its own, which
 * cannot be true all the way round. The number of links proves nothing: it
 * counts copies that another call is about to remove.
 */
async function removeCopy(job: Job, { copy, look, holders, back }: Copy): Promise<void> {
  for (const holder of holders) {
    if (holds(await lookAt(job.disk, holder), look)) return job.disk.unlink(copy)
  }
  if (look.links === 1n && (await putBack(job, copy, back, look)) === "back") return
  lie(job, back, copy, look)
}

/** Removes a further name of a file, which nobody relies on, by the rule of `removeCopy`. */
export async function release(job: Job, copy: string, holders: string[], back: string): Promise<void> {
  let look: Look | undefined
  try {
    look = await lookAt(job.disk, copy)
    if (look) await removeCopy(job, { copy, look, holders, back })
  } catch (error) {
    failedBack(job, copy, error)
    lie(job, back, copy, look)
  }
}

/** A name that the call has made, the box it is taken back through, and where the item lay. */
type TakenBack = { name: string; made: Identity; box: Box; back: string }

/**
 * Takes back a name that the call has made. It is renamed into the box first,
 * so that nothing is unlinked where another program could have saved something.
 */
export async function takeBack(job: Job, { name, made, box, back }: TakenBack): Promise<void> {
  const { disk } = job
  let now = name
  try {
    const seen = await lookAt(disk, name)
    if (!isAsFound(seen, made)) {
      // It has the item's number but not its content: written into, or another file by now. It is left where it is.
      if (holds(seen, made)) lie(job, back, name, made)
      return
    }
    const slot = await returnedPlace(disk, box, basename(back))
    await stepped(job, disk.rename(name, slot), { made: slot, of: name })
    now = slot
    const arrived = await lookAt(disk, slot)
    if (arrived === undefined) return
    if (!holds(arrived, made)) {
      if ((await putBack(job, slot, name, arrived)) !== "back") lie(job, name, slot, arrived)
      return
    }
    // A restore can have taken its item from a name that is no holder. The copy stays then: it could go only once it
    // were back there, and that name would prove nothing.
    if (!isHolder(box, back)) return lie(job, back, slot, arrived)
    await removeCopy(job, { copy: slot, look: arrived, holders: [back], back })
  } catch (error) {
    failedBack(job, now, error)
    lie(job, back, now, made)
  }
}

/**
 * Whether what was just seen at a new name, `there`, is what lies at `from`. The
 * number that a deleted item had can be that of a new file by now, and only two
 * names that hold it at once are one file.
 */
async function isThereAlready(disk: Disk, from: string, there: Look | undefined, seen: Look): Promise<boolean> {
  if (!isAsFound(there, seen)) return false
  return seen.kind === "link" || holds(await lookAt(disk, from), seen)
}

/** A further name to make: what lies at `from`, as `seen` there, is to lie at `to` too. */
type Naming = { from: string; to: string; seen: Look; box: Box }

/**
 * Gives a file a further name by a hard link, and makes a link anew, which both
 * fail where the name is taken. False where the name held it already, as an
 * interrupted call leaves it: the call has then made nothing to take back.
 */
export async function nameAnew(job: Job, { from, to, seen, box }: Naming): Promise<boolean> {
  const { disk } = job
  const isLink = seen.kind === "link"
  const step = { item: from, to, linking: !isLink }
  const nothingMade = async () => {
    if (isLink) await explained(job, step, setTimes(disk, to, seen))
    return false
  }
  // What holds the item before the step is an interrupted call's: nothing is made, and nothing taken back.
  const before = await lookAt(disk, to)
  if (await isThereAlready(disk, from, before, seen)) return nothingMade()
  try {
    if (isLink) await disk.symlink(seen.target!, to)
    else await disk.link(from, to)
  } catch (error) {
    if (hasSystemCode(error, "EEXIST")) {
      if (await isThereAlready(disk, from, await lookAt(disk, to), seen)) return nothingMade()
      throw await explain(disk, job.shown, error, step)
    }
    if (before || !(await tookEffect(job, { made: to, of: from, holding: seen }))) {
      throw await explain(disk, job.shown, error, step)
    }
  }
  const back = { name: to, box, back: from }
  let made: Look | undefined
  try {
    if (isLink) await setTimes(disk, to, seen)
    made = await lookAt(disk, to)
  } catch (error) {
    await takeBack(job, { ...back, made: seen })
    throw await explain(disk, job.shown, error, step)
  }
  if (isAsFound(made, seen)) return true
  // A further name of something else, such as of what a link at the old name leads to. A lone file is not ours.
  if (made && made.links > 1n) await takeBack(job, { ...back, made })
  throw staleError(job.shown(from))
}

/** An old name to give up: `keeper` holds the item by now, and `slot` is where in a box it is renamed to. */
type GivingUp = { at: string; item: Identity; keeper: string; slot: string }

/** What became of the old name's content when the new name no longer holds the item: the move failed. */
async function losingKeeper(job: Job, at: string, slot: string, arrived: Look): Promise<never> {
  if ((await putBack(job, slot, at, arrived)) !== "back") lie(job, at, slot, arrived)
  throw staleError(job.shown(at))
}

/**
 * The old name went away by another hand. Where the new name holds the item the
 * move is done: it is there and no longer where it was.
 */
async function alreadyGivenUp(job: Job, { at, item, keeper }: GivingUp): Promise<MoveResult> {
  // No name is known to have held the file since, so its number alone does not prove it.
  if (isAsFound(await lookAt(job.disk, keeper), item)) return {}
  throw staleError(job.shown(at))
}

/**
 * Gives up the old name of a file or a link by renaming it into a box, where it
 * has to prove to be the item before it is removed. What another program saved
 * under the old name in the meantime goes back there.
 */
export async function giveUp(job: Job, givingUp: GivingUp): Promise<MoveResult> {
  const { disk, shown } = job
  const { at, item, keeper, slot } = givingUp
  try {
    await stepped(job, disk.rename(at, slot), { made: slot, of: at })
  } catch (error) {
    // `ENOENT` can also be of a folder of the box that went away, with the old name still there.
    if (isGone(error) && !(await lookAt(disk, at))) return alreadyGivenUp(job, givingUp)
    throw await explain(disk, shown, error, { item: at })
  }
  let arrived: Look | undefined
  let kept: Look | undefined
  try {
    arrived = await lookAt(disk, slot)
    kept = await lookAt(disk, keeper)
  } catch (error) {
    await giveBack(job, slot, at)
    throw error
  }
  if (arrived === undefined) return alreadyGivenUp(job, givingUp)
  const isItem = isSame(arrived, item)
  // Where the box does not hold the item, the number at the new name alone does not prove it is still there.
  if (!(isItem ? holds(kept, item) : isAsFound(kept, item))) return losingKeeper(job, at, slot, arrived)
  if (isItem) {
    // The move is done; a name that stays in the trash is a leftover that a read tells of.
    await disk.unlink(slot).catch(() => {})
    return {}
  }
  return { newer: shown((await putBack(job, slot, at, arrived)) === "kept" ? slot : at) }
}
