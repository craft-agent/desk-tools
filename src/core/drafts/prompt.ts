import type { CallDescription } from "../tool"
import type { Translations } from "../words"
import type { JobPlace, OpenedDraft } from "./job"

/**
 * What the prompt shows before a draft is opened: the folder, its place and
 * whether it is made. A native plugin pins what this gives, so a call whose
 * folder was made after the prompt fails once as `stale`, and the next one
 * uses that folder.
 */
export function describeOpening({ folder }: JobPlace, { entry, isNew }: OpenedDraft): CallDescription {
  return {
    headline: { text: "About to open the draft {name}", values: { name: entry.name } },
    facts: [
      { label: "Project", value: folder.project ?? { text: "none, at the desk's root" } },
      {
        label: "Makes",
        value: isNew
          ? { text: "a new folder" }
          : { text: "nothing, it is there since {day}", values: { day: entry.draft.started } },
      },
    ],
  }
}

/** The translations of the words of `desk_draft_ensure`. */
export const DRAFT_ENSURE_TRANSLATIONS: Translations = {
  ja: {
    "Open a draft": "下書きを開く",
    "About to open the draft of a job": "作業の下書きを開こうとしています",
    "About to open the draft {name}": "下書き {name} を開こうとしています",
    Project: "プロジェクト",
    Makes: "作成",
    "none, at the desk's root": "なし（デスクの直下）",
    "a new folder": "新しいフォルダ",
    "nothing, it is there since {day}": "なし（{day} から存在）",
  },
}
