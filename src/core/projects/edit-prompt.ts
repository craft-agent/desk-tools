import type { Audience } from "../layout/audience"
import { LINKS_AFTER_FACT } from "../links/prompt"
import type { CallDescription } from "../tool"
import type { Translations } from "../words"
import { itemsPin } from "../writes/prompt"

/** What a call will change of a project's record, as its prompt shows it. */
export type EditShown = {
  path: string
  audience: Audience
  /** The name to use in a text, as the record has it now. */
  mainName?: string
  changed: readonly string[]
  /** What goes and what comes, by field. */
  changes: string
  /** The projects that have a name of this one already, or name one of its repositories as it does. */
  shared: readonly string[]
  /** What tells the record that is replaced and the one that replaces it. */
  found: readonly string[]
  /** Whether the links to clones are put in order after the call. */
  linking: boolean
}

/**
 * The description of a call. A native plugin pins it, so a call whose record
 * has changed since the prompt fails as `stale`.
 */
export function describeEdit({
  path,
  audience,
  mainName,
  changed,
  changes,
  shared,
  found,
  linking,
}: EditShown): CallDescription {
  return {
    headline: { text: "About to change the record of {project}", values: { project: path } },
    facts: [
      ...(mainName === undefined ? [] : [{ label: "Name", value: mainName }]),
      { label: "Fields", value: changed.join(", ") },
      { label: "Audience", value: audience },
      ...(shared.length > 0 ? [{ label: "Shared with", value: shared.join(", ") }] : []),
      ...(linking ? [LINKS_AFTER_FACT] : []),
    ],
    text: { label: "Changes", body: changes },
    pins: { items: itemsPin([{ path, pin: JSON.stringify([audience, shared, ...found]) }]) },
  }
}

/** The translations of the words of `desk_project_edit`. */
export const PROJECT_EDIT_TRANSLATIONS: Translations = {
  ja: {
    "Change a project's record": "プロジェクトの記録を変更する",
    "About to change what is recorded of a project": "プロジェクトの記録内容を変更しようとしています",
    "About to change the record of {project}": "プロジェクト {project} の記録を変更しようとしています",
    Name: "名前",
    Fields: "変更する項目",
    Audience: "公開範囲",
    "Shared with": "同じ名前・リポジトリのプロジェクト",
    Changes: "変更内容",
  },
}
