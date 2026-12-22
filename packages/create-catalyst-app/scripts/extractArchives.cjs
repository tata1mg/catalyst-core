const tar = require("tar")

function extractScaffoldArchive(
    packageFilePath,
    cwd,
    {
        subDirectoriesToExtract,
        commonCodeDirectory,
        selectedTemplateCode,
        tailwindCodeDirectory,
        extractionDestination,
    }
) {
    tar.extractSync({
        file: packageFilePath,
        cwd,
        filter: (entryPath, entry) => {
            const shouldExtract = subDirectoriesToExtract.reduce((acc, item) => {
                return acc || entryPath.startsWith(item)
            }, false)
            if (!shouldExtract) return false
            if (entry.path.startsWith(commonCodeDirectory)) {
                entry.path = entry.path.replace(commonCodeDirectory, extractionDestination)
            } else if (entry.path.startsWith(selectedTemplateCode)) {
                entry.path = entry.path.replace(selectedTemplateCode, extractionDestination)
            } else if (entry.path.startsWith(tailwindCodeDirectory)) {
                entry.path = entry.path.replace(tailwindCodeDirectory, extractionDestination)
            }
            return true
        },
    })
}

function extractMcpArchive(tarballPath, mcpDir, repoMcpDir) {
    tar.extractSync({
        file: tarballPath,
        cwd: mcpDir,
        strip: 4,
        filter: (entryPath) => entryPath === repoMcpDir || entryPath.startsWith(`${repoMcpDir}/`),
    })
}

module.exports = { extractScaffoldArchive, extractMcpArchive }
