import childPathOutsideParent from "./childPathOutsideParent.js"
import routeFetchersUnreachable from "./routeFetchersUnreachable.js"
import serverSearchParams from "./serverSearchParams.js"

/** @type {import("../walk.js").Rule[]} */
export const RULES = [routeFetchersUnreachable, childPathOutsideParent, serverSearchParams]
