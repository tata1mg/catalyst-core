"use strict"

const OUTPUT = "build.rolldownOptions.output"
const DROP_CONSOLE = `Use ${OUTPUT}.minify.compress.dropConsole.`
const DROP_DEBUGGER = `Vite 8 strips debugger by default. To set it explicitly, use ${OUTPUT}.minify.compress.dropDebugger.`
const LEGAL_COMMENTS = `Use ${OUTPUT}.comments.legal.`
const BANNER = `Use ${OUTPUT}.postBanner.`
const FOOTER = `Use ${OUTPUT}.postFooter.`
const MANUAL_CHUNKS = `Move the chunk rules to ${OUTPUT}.codeSplitting.groups; Catalyst appends your groups to its own vendor groups.`
const OPTIMIZE_DEPS = "Use optimizeDeps.rolldownOptions (define, loader, plugins are converted today)."

module.exports = { DROP_CONSOLE, DROP_DEBUGGER, LEGAL_COMMENTS, BANNER, FOOTER, MANUAL_CHUNKS, OPTIMIZE_DEPS }
