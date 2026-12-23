import { describe, expect, it } from "vitest"
import { matchRoutes } from "react-router"
import { fastMatchRoutes, fastMatchRoutesWithPath } from "../../src/router/fastMatchRoutes.js"

const C = (name: string) => {
    const Comp = () => null
    Comp.displayName = name
    return Comp
}

const Home = C("Home")
const About = C("About")
const Breed = C("Breed")
const BreedTab = C("BreedTab")
const Layout = C("Layout")
const Shop = C("Shop")
const Product = C("Product")
const ProductReview = C("ProductReview")
const OptionalLangAbout = C("OptionalLangAbout")
const OptionalFooBar = C("OptionalFooBar")
const Files = C("Files")
const CaseSensitivePage = C("CaseSensitivePage")
const CaseInsensitivePage = C("CaseInsensitivePage")
const ExactSameFirst = C("ExactSameFirst")
const ExactSameSecond = C("ExactSameSecond")
const CatchAll = C("CatchAll")

const complexRoutes: any[] = [
    {
        path: "/",
        component: Layout,
        children: [
            { index: true, component: Home },
            { path: "about", component: About },
            { path: "breed/:breed", component: Breed },
            { path: "breed/:breed/:tab?", component: BreedTab },
            {
                path: "shop",
                component: Shop,
                children: [
                    { path: "product/:id", component: Product },
                    { path: "/shop/product/:id/reviews", component: ProductReview },
                ],
            },
        ],
    },
    { path: "/:lang?/localized", component: OptionalLangAbout },
    { path: "/foo?/bar", component: OptionalFooBar },
    { path: "/files/*", component: Files },
    { path: "/Sensitive", caseSensitive: true, component: CaseSensitivePage },
    { path: "/sensitive", component: CaseInsensitivePage },
    { path: "/dup", component: ExactSameFirst },
    { path: "/dup", component: ExactSameSecond },
    { path: "*", component: CatchAll },
]

const normalize = (matches: any[] | null) =>
    matches?.map((m) => ({
        params: m.params,
        pathname: m.pathname,
        pathnameBase: m.pathnameBase,
        routePath: m.route.path,
        routeIndex: m.route.index,
        routeName: m.route.component?.displayName,
    })) ?? null

const testUrls = [
    "/",
    "/?a=1&b=2#hash",
    "/about",
    "/about/",
    "/ABOUT",
    "/about?ref=home",
    "/breed/labrador",
    "/breed/labrador/",
    "/breed/golden%20retriever",
    "/breed/a%2Fb/details",
    "/breed/labrador/photos",
    "/breed/labrador/photos?page=2",
    "/breed/%ZZ",
    "/shop/product/42",
    "/shop/product/42/reviews",
    "/localized",
    "/en/localized",
    "/fr/localized/",
    "/bar",
    "/foo/bar",
    "/files",
    "/files/",
    "/files/a/b/c.png",
    "/files/a%20b/c.png",
    "/Sensitive",
    "/sensitive",
    "/SENSITIVE",
    "/dup",
    "/unknown/path/here",
    "//double//slash",
    "/about//",
    "",
]

describe("fastMatchRoutes parity with react-router matchRoutes", () => {
    it.each(testUrls)("matches identically for %j", (url) => {
        const expected = matchRoutes(complexRoutes, url)
        const actual = fastMatchRoutes(complexRoutes, url)
        expect(normalize(actual)).toEqual(normalize(expected))
    })

    it("matches identically for object location args", () => {
        for (const loc of [{ pathname: "/breed/pug" }, { pathname: "/shop/product/9" }, { pathname: "" }]) {
            expect(normalize(fastMatchRoutes(complexRoutes, loc))).toEqual(
                normalize(matchRoutes(complexRoutes, loc))
            )
        }
    })

    it("respects non-root basename identically", () => {
        for (const url of ["/app", "/app/", "/app/about", "/app/breed/husky", "/other/about"]) {
            expect(normalize(fastMatchRoutes(complexRoutes, url, "/app"))).toEqual(
                normalize(matchRoutes(complexRoutes, url, "/app"))
            )
        }
    })

    it("returns accurate indexPath trail matching children positions", () => {
        const res = fastMatchRoutesWithPath(complexRoutes, "/shop/product/42/reviews")
        expect(res).not.toBeNull()
        expect(res!.indexPath).toEqual([0, 4, 1])
        expect(res!.matches.map((m) => (m.route as any).component?.displayName)).toEqual([
            "Layout",
            "Shop",
            "ProductReview",
        ])
    })

    it("returns fresh params objects on repeated static hits (no cross-request mutation leak)", () => {
        const first = fastMatchRoutes(complexRoutes, "/about")
        ;(first![0].params as any).polluted = "yes"
        const second = fastMatchRoutes(complexRoutes, "/about")
        expect((second![0].params as any).polluted).toBeUndefined()
    })

    it("isolates compiled caches by routes array reference", () => {
        const A = C("A")
        const B = C("B")
        const r1 = [{ path: "/x", component: A }]
        const r2 = [{ path: "/x", component: B }]
        expect((fastMatchRoutes(r1, "/x")![0].route as any).component).toBe(A)
        expect((fastMatchRoutes(r2, "/x")![0].route as any).component).toBe(B)
    })

    it("handles 300-route flat table identically to react-router", () => {
        const routes300: any[] = []
        for (let i = 0; i < 297; i++) {
            routes300.push({ path: `/section-${i}/:slug/:id`, component: C(`S${i}`) })
        }
        routes300.push({ path: "/breed/:breed", component: Breed })
        routes300.push({ path: "/static", component: About })
        routes300.push({ path: "*", component: CatchAll })

        for (const url of ["/section-0/a/1", "/section-296/z/99", "/breed/beagle", "/static", "/nope"]) {
            expect(normalize(fastMatchRoutes(routes300, url))).toEqual(normalize(matchRoutes(routes300, url)))
        }
    })
})
