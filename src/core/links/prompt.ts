import type { CallDescription, CallFact } from "../tool"
import type { Translations } from "../words"

/** What the prompt of a call that changes repositories says of the links. */
export const LINKS_AFTER_FACT: CallFact = {
  label: "Links",
  value: { text: "put in order after it, also in the other projects that it concerns" },
}

/**
 * The description of a call that puts the links in order. It is the same
 * whatever clones there are, since what is approved is that the links follow
 * the records. `project` is the path of the one that the call names.
 */
export function describeLinks(project: string | undefined): CallDescription {
  return {
    headline: { text: "About to put the links to clones in order" },
    facts: [
      ...(project === undefined ? [] : [{ label: "Project", value: project }]),
      {
        label: "Changes",
        value: { text: "makes what is missing, takes away what is out of date, and touches nothing else" },
      },
    ],
  }
}

/** The translations of the words of `desk_project_link`, and of what other prompts say of the links. */
export const PROJECT_LINK_TRANSLATIONS: Translations = {
  ja: {
    "Put the links to clones in order": "クローンへのリンクを整える",
    "About to put the links to clones in order": "クローンへのリンクを整えようとしています",
    Project: "プロジェクト",
    "makes what is missing, takes away what is out of date, and touches nothing else":
      "足りないリンクを作り、古くなったリンクを消します。ほかのものには触りません。",
    Links: "リンク",
    "put in order after it, also in the other projects that it concerns":
      "このあとで整える（関係するほかのプロジェクトも対象）",
  },
}
