import { promptUnits } from "../core/writes/prompt"
import { DRAFTS, put, writesDesk } from "../core/writes/writes.testing"
import { ALL_TRANSLATIONS } from "../words"
import { approvalOf } from "./pin"
import { PACKAGE_TOOLS } from "./tools"
import { promptTranslator, promptWords } from "./words"

/** A name with all that a chat could read as markup or escape, and what a prompt shows as a mark. */
export const HOSTILE = "a \"b\" & <c> 'd' *e* _f_ ~g~ |h| #i -j .k !l (m) [n] {o} +p =q @r `s` \\t\u200b\n\u{1F600}.txt"

const CALLS = {
  "one item": [`${DRAFTS}/${HOSTILE}`],
  "several items": [`${DRAFTS}/${HOSTILE}`, `${DRAFTS}/<&> \u3164.md`],
}

export const LANGUAGES = ["en", "ja"] as const

/** A desk that holds what the calls name. */
export async function promptsDesk() {
  const desk = await writesDesk()
  for (const path of CALLS["several items"]) await put(desk.root, path, "text")
  return desk
}

export const discardTool = PACKAGE_TOOLS.find((tool) => tool.id === "desk_trash_add")!

const contextOf = (file: string) => ({ cwd: "/", options: { layout_file: file } })

/** Each call in each language: its arguments, and the most its prompt may take. */
export async function discardCalls(file: string) {
  const calls = []
  for (const [name, paths] of Object.entries(CALLS)) {
    const units = promptUnits(await discardTool.describe!({ paths }, contextOf(file)))
    for (const language of LANGUAGES) calls.push({ name: `${name}, ${language}`, language, args: { paths }, units })
  }
  return calls
}

/** What `target` prints of each call for a plugin that draws the card itself, with the most that its prompt may take. */
export async function discardPrompts(file: string) {
  const prompts = []
  for (const { name, language, args, units } of await discardCalls(file)) {
    const t = promptTranslator(ALL_TRANSLATIONS, language)
    const { description } = await approvalOf(discardTool, args, contextOf(file), undefined, t)
    prompts.push({ name, units, description, words: promptWords(t) })
  }
  return prompts
}
