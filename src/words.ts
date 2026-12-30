import { mergeTranslations, type Translations } from "./core"
import { DRAFT_ENSURE_TRANSLATIONS } from "./core/drafts/prompt"
import { FACT_TRANSLATIONS } from "./core/facts"
import { TRASH_ADD_TRANSLATIONS } from "./core/trash/add"
import { TRASH_RESTORE_TRANSLATIONS } from "./core/trash/restore"

/** The translations of every tool's words, per language, which the native plugins use in their approval prompts. */
export const ALL_TRANSLATIONS: Translations = mergeTranslations(
  FACT_TRANSLATIONS,
  DRAFT_ENSURE_TRANSLATIONS,
  TRASH_ADD_TRANSLATIONS,
  TRASH_RESTORE_TRANSLATIONS,
)
