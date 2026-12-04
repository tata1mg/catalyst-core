# AUDIT-001

**Category:** AUDIT

## Message

A route's page defines fetchers or metadata that Catalyst never calls

## Details

Catalyst calls a page's serverFetcher and clientFetcher only after it calls load() on the route's component (or Component). split() gives a page load(). A page imported directly has no load(), and Catalyst never loads an element, so either page renders without its data. Catalyst reads setMetaData only from component, so a page passed as Component or element gets no meta tags.

## Suggested action

Create the page with split(() => import("...")) and pass it as the route's component.
