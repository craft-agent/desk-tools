import { join } from "node:path"
import { contentOf, readRecord } from "./box"
import { realDisk } from "./disk"
import { lookAt } from "./identity"
import {
  boxesOf,
  complaintsOf,
  isAmong,
  isInTrash,
  lockless,
  OTHER_PLACE,
  PLACE,
  systemError,
  thingsAt,
  trashOf,
  unrecorded,
  watched,
  type Coming,
  type Thing,
} from "./moves.testing"
import { pairOn, type Call, type Pair, type Scene } from "./scenes.testing"
import { isBlind, liesAt, type Result } from "./trials.testing"

export type Ended = { result?: Result; error?: any }

export const ended = (run: Promise<Result>): Promise<Ended> =>
  run.then(
    (result) => ({ result }),
    (error) => ({ error }),
  )

/** A call held before each of its operations until it is let on, whose operation `failing` fails. */
function held(call: Call, failing?: number) {
  const ops: Coming[] = []
  let budget = 0
  let resume: (() => void) | undefined
  let halt = () => {}
  let end: Promise<Ended> | undefined
  const holding = watched(async (coming) => {
    while (budget === 0) {
      await new Promise<void>((go) => {
        resume = go
        halt()
      })
    }
    budget -= 1
    ops.push(coming)
    if (ops.length === failing) throw systemError("EIO", `at ${coming.op}`)
  })
  // These schedules are what the lock keeps our own calls from, so they run without it.
  const disk = lockless(holding)
  /** Lets the call run this many operations more; resolves when it is held again or has ended. */
  const advance = async (steps: number) => {
    budget = steps
    const halted = new Promise<void>((done) => (halt = done))
    if (!end) {
      end = ended(call.run(disk))
    } else {
      const go = resume
      resume = undefined
      go?.()
    }
    await Promise.race([halted, end])
  }
  return { ops, advance, finish: async () => (await advance(Infinity), end!) }
}

/** No call runs more operations than this, also where it takes its steps back. */
const MOST_STEPS = 70

/**
 * Runs schedules picked by chance, the same ones each time, in which one step
 * of one call fails, and says which of them removed a file: one that is then
 * neither on the desk nor anywhere in a trash. A call that ends before the step
 * drawn for it fails at an earlier one instead, so that every schedule has its
 * failure.
 */
export async function removals(scene: Scene, count: number, done: (root: string) => Promise<void>): Promise<string[]> {
  let state = 1
  const upTo = (most: number) => (state = (state * 48271) % 2147483647) % (most + 1)
  const schedules = Array.from({ length: count }, () => ({
    call: upTo(1),
    step: 1 + upTo(MOST_STEPS),
    first: upTo(MOST_STEPS),
    second: upTo(MOST_STEPS),
  }))
  return complaintsOf(schedules, async ({ call, step, first, second }) => {
    for (let failing = step; ;) {
      const pair = await pairOn(scene)
      const [one, other] = pair.calls.map((each, index) => held(each, index === call ? failing : undefined)) as [
        ReturnType<typeof held>,
        ReturnType<typeof held>,
      ]
      await one.advance(first)
      await other.advance(second)
      await one.finish()
      await other.finish()
      const things = await thingsAt(pair.root)
      await done(pair.root)
      const ran = [one, other][call]!.ops.length
      // Up to the step that fails a run is the same each time, so the earlier one is reached.
      if (ran < failing) {
        failing = 1 + ((failing - 1) % ran)
        continue
      }
      const wrong = pair.originals
        .filter((thing) => !isAmong(things, thing))
        .map((thing) => `no "${thing.content ?? thing.target}"`)
      if (Math.max(one.ops.length, other.ops.length) > MOST_STEPS) wrong.push("a call ran more than MOST_STEPS")
      return wrong.map((text) => `call ${call} fails at ${failing}, first ${first}, second ${second}: ${text}`)
    }
  })
}

/** Where each original has to be: at a place of the desk, or in a box that gives it as its item. */
async function gone(root: string, originals: Thing[]): Promise<string[]> {
  const items: string[] = []
  for (const place of [PLACE, OTHER_PLACE]) {
    for (const at of await boxesOf(root, place)) {
      const box = { trash: trashOf(root, place), at }
      const record = await readRecord(realDisk, box)
      const content = record && (await contentOf(realDisk, box, record))
      if (content?.state === "item") items.push(content.at)
    }
  }
  const things = await thingsAt(root)
  const safe = things.filter((thing) => !isInTrash(thing.path) || items.includes(thing.path))
  return originals.filter((thing) => !isAmong(safe, thing)).map((thing) => `no holder has "${thing.content}"`)
}

export async function judge({ root, calls, originals }: Pair, ends: Ended[]): Promise<string[]> {
  const wrong = [...(await gone(root, originals))]
  if ((await unrecorded(root)).length > 0) wrong.push("a box holds something without a record")
  for (const [index, { result, error }] of ends.entries()) {
    for (const { at } of error?.details?.lies ?? []) {
      if (!(await lookAt(realDisk, join(root, at)))) wrong.push(`says a file lies at ${at}, where none does`)
    }
    if (!result) continue
    const [call, other, end] = [calls[index]!, calls[1 - index]!, ends[1 - index]!]
    const place = call.place(result)
    const told = (end.error?.details?.lies ?? []).some(({ path }: { path: string }) => place === join(root, path))
    const taken = other.takes.includes(place) && (end.result !== undefined || told)
    if (!taken && !(await liesAt(place, call.item))) wrong.push(`call ${index} succeeded without its item at ${place}`)
  }
  return wrong
}

/**
 * The points of a call, between its first and its last, at which the other one
 * can tell that it stands: after each operation that the other could see. At
 * the last one it is as good as finished.
 */
const between = (ops: Coming[], shared: string | undefined, root: string) =>
  ops.flatMap((coming, index) => (isBlind(coming, root, shared) ? [] : [index + 1])).slice(0, -1)

/**
 * Lets the first call go to each of its points, the second to each of its own,
 * then the first to its end, then the second to its end. Schedules that come
 * to the same as another one are left out: a first call that is finished or a
 * second one that has not started before the first one goes on.
 */
export async function crossed(scene: Scene, done: (root: string) => Promise<void>) {
  let runs = 0
  const points = new Map<number, [number[], number[]]>()
  const trace = async (i: number, j: number) => {
    const pair = await pairOn(scene)
    const [first, second] = pair.calls.map((call) => held(call)) as [ReturnType<typeof held>, ReturnType<typeof held>]
    await first.advance(i)
    await second.advance(j)
    const ends = [await first.finish(), await second.finish()]
    runs += 1
    const wrong = await judge(pair, ends)
    await done(pair.root)
    points.set(i, [between(first.ops, pair.shared, pair.root), between(second.ops, pair.shared, pair.root)])
    return wrong.map((text) => `first ${i}, second ${j}: ${text}`)
  }
  const alone = await trace(0, 0)
  const starts = [0, ...points.get(0)![0]]
  // What the second call does depends on where the first one stands, so its points are found from there.
  const whole = await complaintsOf(starts, (i) => trace(i, Infinity))
  const rest = starts.flatMap((i) => points.get(i)![1].map((j) => [i, j] as const))
  const parts = await complaintsOf(rest, ([i, j]) => trace(i, j))
  return { wrong: [...alone, ...whole, ...parts], runs }
}
