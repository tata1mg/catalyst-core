# Search

Search lets a reader find a docs or release page by title from anywhere on the site and jump to it without a full page load.

## Sub-features

- `search-open-button` opens the dialog from the navbar `Search` button.
- `search-open-shortcut` opens it with ⌘K, or Ctrl+K off macOS.
- `search-match` lists matching pages as links, each with a title and section.
- `search-open-result` navigates to the chosen page and closes the dialog.

## How to get to it (user POV)

- Click `Search documentation…` (accessible name `Search`) in the navbar.
- Press ⌘K / Ctrl+K on any page.

## Driving it with verify-docs

Preconditions:

- `$V doctor` passes.
- The query matches at least one page title. `nonce` matches the CSP and shell guides.

- **Open from the navbar.** Run `$V drive search nonce`. The recipe clicks the button named `Search`, and a dialog named `Search documentation` appears.
- **Type a query.** The recipe fills the input with placeholder `Search documentation…`. Links appear under `.search-results`, and `search.json` has `resultCount > 0`.
- **Open a result.** The recipe clicks the first link. The dialog detaches, `after` differs from `before`, and `heading` is the new page's H1.
- **Shortcut.** From the opened page, the recipe presses ⌘K (Ctrl+K off macOS), and `reopened: true` is recorded.
- **Proof.** `search-results.aria.txt` and `search-results.png` show the dialog with the query and the results. `search-opened.png` shows the destination page.

## Gotchas

- The dialog fades in. Screenshots wait for animations to finish, and a fixed sleep would be flaky.
- ⌘K is intercepted only when focus isn't in an editable field. Pressing it inside the search input does nothing new.
- An empty query shows no list. A query with no matches shows `.search-empty`, not an error.
- Results come from a manifest built at build time. A page added without rebuilding won't appear.
