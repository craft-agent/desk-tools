import type { Audience } from "../layout/audience"
import { LINKS_AFTER_FACT } from "../links/prompt"
import type { CallDescription } from "../tool"
import type { Translations } from "../words"
import { itemsPin } from "../writes/prompt"

/** What a call will do to a project, as its prompt shows it. */
export type EnsureShown = {
  path: string
  audience: Audience
  /** Whether the call makes the project's folder. */
  making: boolean
  /** Whether the call makes folders that a project lacks. */
  completing: boolean
  /** Every folder that the call makes, those of the records among them, from the desk's root. */
  folders: readonly string[]
  /** The record that the call writes. */
  record?: { file: string; text: string }
  /** The projects that have a name of this one already, or name one of its repositories as it does. */
  shared: readonly string[]
  /** What tells the places that the call writes to from what they were. */
  found: readonly (string | null)[]
  /** Whether the links to clones are put in order after the call. */
  linking: boolean
}

function headlineText({ making, completing, record }: EnsureShown): string {
  if (making) return "About to make the project {project}"
  if (completing) return "About to complete the project {project}"
  return record ? "About to record the project {project}" : "Nothing is missing in the project {project}"
}

/**
 * The description of a call. A native plugin pins it, so a call whose places
 * have changed since the prompt fails as `stale`.
 */
export function describeEnsure(shown: EnsureShown): CallDescription {
  const { path, audience, folders, record, shared, found, linking } = shown
  const pinned = JSON.stringify([audience, folders, record?.file, record?.text, shared, found])
  return {
    headline: { text: headlineText(shown), values: { project: path } },
    facts: [
      { label: "Audience", value: audience },
      ...(folders.length > 0 ? [{ label: "Folders", value: folders.join(", ") }] : []),
      ...(record ? [{ label: "Record", value: record.file }] : []),
      ...(shared.length > 0 ? [{ label: "Shared with", value: shared.join(", ") }] : []),
      ...(linking ? [LINKS_AFTER_FACT] : []),
    ],
    ...(record && { text: { label: "Record", body: record.text } }),
    pins: { items: itemsPin([{ path, pin: pinned }]) },
  }
}

/** The translations of the words of `desk_project_ensure`. */
export const PROJECT_ENSURE_TRANSLATIONS: Translations = {
  ja: {
    "Make a project": "プロジェクトを作る",
    "About to make a project": "プロジェクトを作成しようとしています",
    "About to make the project {project}": "プロジェクト {project} を作成しようとしています",
    "About to complete the project {project}": "プロジェクト {project} の不足分を作成しようとしています",
    "About to record the project {project}": "プロジェクト {project} の記録を作成しようとしています",
    "Nothing is missing in the project {project}": "プロジェクト {project} に不足しているものはありません",
    Audience: "公開範囲",
    Folders: "フォルダ",
    Record: "記録",
    "Shared with": "同じ名前・リポジトリのプロジェクト",
  },
}
