import { PROJECT } from "../project"

/** The release this code was built as; the source run unbuilt is none. */
const VERSION = typeof __VERSION__ === "string" ? __VERSION__ : undefined

/**
 * The command a person runs to make the desk's layout. It goes through npx,
 * since a plugin install puts no program on the person's PATH, and names the
 * release, since npx would else run whatever version its cache holds.
 */
export const INIT_COMMAND = `npx -y -p ${PROJECT.npmPackage}${VERSION === undefined ? "" : `@${VERSION}`} ${PROJECT.cli} init`
