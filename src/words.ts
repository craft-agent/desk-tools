import { mergeTranslations, type Translations } from "./core"
import { DRAFT_ENSURE_TRANSLATIONS } from "./core/drafts/prompt"
import { FACT_TRANSLATIONS } from "./core/facts"
import { INBOX_MOVE_TRANSLATIONS } from "./core/filing/move"
import { DRAFT_PROMOTE_TRANSLATIONS } from "./core/filing/promote"
import { PROJECT_LINK_TRANSLATIONS } from "./core/links/prompt"
import { PERSON_DISCARD_TRANSLATIONS } from "./core/people/discard"
import { PERSON_EDIT_TRANSLATIONS } from "./core/people/edit-prompt"
import { PERSON_ENSURE_TRANSLATIONS } from "./core/people/ensure-prompt"
import { PERSON_RESTORE_TRANSLATIONS } from "./core/people/restore-prompt"
import { PROJECT_EDIT_TRANSLATIONS } from "./core/projects/edit-prompt"
import { PROJECT_ENSURE_TRANSLATIONS } from "./core/projects/ensure-prompt"
import { TRASH_ADD_TRANSLATIONS } from "./core/trash/add"
import { TRASH_RESTORE_TRANSLATIONS } from "./core/trash/restore"

/** The translations of every tool's words, per language, which the native plugins use in their approval prompts. */
export const ALL_TRANSLATIONS: Translations = mergeTranslations(
  FACT_TRANSLATIONS,
  DRAFT_ENSURE_TRANSLATIONS,
  DRAFT_PROMOTE_TRANSLATIONS,
  INBOX_MOVE_TRANSLATIONS,
  TRASH_ADD_TRANSLATIONS,
  TRASH_RESTORE_TRANSLATIONS,
  PROJECT_ENSURE_TRANSLATIONS,
  PROJECT_EDIT_TRANSLATIONS,
  PROJECT_LINK_TRANSLATIONS,
  PERSON_ENSURE_TRANSLATIONS,
  PERSON_EDIT_TRANSLATIONS,
  PERSON_DISCARD_TRANSLATIONS,
  PERSON_RESTORE_TRANSLATIONS,
)
