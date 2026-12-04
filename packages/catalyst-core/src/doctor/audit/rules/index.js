import childPathOutsideParent from "./childPathOutsideParent.js"
import serverSearchParams from "./serverSearchParams.js"

/** @type {import("../walk.js").Rule[]} */
export const RULES = [childPathOutsideParent, serverSearchParams]
