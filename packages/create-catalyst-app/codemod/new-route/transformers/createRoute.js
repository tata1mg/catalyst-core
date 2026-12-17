const pc = require("ansis")

module.exports = function (fileInfo, api, options) {
    const jscodeshift = api.jscodeshift
    const root = jscodeshift(fileInfo.source)

    const { routePath, componentName } = options

    // Create a new route object using a template expression
    const newObject = jscodeshift.template.expression`
    {
        path: ${JSON.stringify(routePath)},
        end: true,
        component: ${componentName}
    }
    `

    // serverFetcher and clientFetcher only run for pages loaded with split(),
    // so reuse the file's split import, or add one from catalyst-core.
    const coreImports = root.find(jscodeshift.ImportDeclaration, { source: { value: "catalyst-core" } })
    const splitSpecifier = coreImports
        .find(jscodeshift.ImportSpecifier, { imported: { name: "split" } })
        .nodes()[0]
    const splitName = splitSpecifier ? (splitSpecifier.local || splitSpecifier.imported).name : "split"
    if (!splitSpecifier) {
        const namedImport = coreImports
            .nodes()
            .find(
                (node) =>
                    node.importKind !== "type" &&
                    !node.specifiers.some((s) => s.type === "ImportNamespaceSpecifier")
            )
        if (namedImport) {
            namedImport.specifiers.push(jscodeshift.importSpecifier(jscodeshift.identifier("split")))
        } else {
            root.find(jscodeshift.Program)
                .get("body", 0)
                .insertBefore(`import { split } from "catalyst-core"`)
        }
    }

    // Declare the page before the routes array that uses it.
    const pageDeclaration = `const ${componentName} = ${splitName}(() => import("@containers/${componentName}/${componentName}"))`
    let routesStatement = root.find(jscodeshift.VariableDeclarator, { id: { name: "routes" } }).paths()[0]
    while (routesStatement && routesStatement.parent.node.type !== "Program") {
        routesStatement = routesStatement.parent
    }
    if (routesStatement) {
        routesStatement.insertBefore(pageDeclaration)
    } else {
        root.find(jscodeshift.ImportDeclaration).paths().at(-1).insertAfter(pageDeclaration)
    }

    root.find(jscodeshift.VariableDeclarator, { id: { name: "routes" } }).forEach((path) => {
        // Ensure we are modifying the top-level array expression
        if (path.value.init.type === "ArrayExpression") {
            path.value.init.elements.push(newObject)
        }
    })

    console.log(pc.green("\nNew route added successfully."))
    return root.toSource()
}
