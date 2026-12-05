# Wiki tabs and remembered state

Date: 2026-12-05. Status: approved.

## Intent

Switching to another screen destroys the wiki view, so the open page, scroll position, edit mode,
search and open folders are lost. The wiki should be exactly as it was left, and hold several pages
in tabs, as Obsidian does.

Found while reading the code: text typed in the last second before switching screen or page is never
saved. This is fixed here too.

## Goals, non-goals

- Goals: tabs; state kept across screen switches, pop-out and app restart; no typed text lost.
- Non-goals: split panes, pinned tabs, back/forward history, restoring the text cursor or undo history.

## Approaches

- **Save the wiki's state on this PC and restore it. Picked.** Survives restart and pop-out.
- Keep the wiki hidden instead of destroyed. Less code, but forgets on restart and pop-out.

## Behaviour

- A tab strip above the page: `[ Session 3 × ][ Barkeep × ][ + ]`.
- Clicking a page (tree, search result, link, "linked from") opens it in the current tab.
- Ctrl+click, middle-click, or right-click "Open in new tab" opens it in a new tab.
- "+" opens an empty tab; the next page opened fills it.
- The tab's ×, a middle-click on the tab, or Ctrl+W closes it. Ctrl+Tab and Ctrl+Shift+Tab switch tabs.
- Tabs can be dragged into another order.
- Each tab keeps its page, scroll position and read or edit mode.
- Tabs, active tab, open folders, search and tree scroll are kept per campaign.
- Renaming or moving a page or folder keeps its tabs. Deleting in the app closes them.
- A remembered page that cannot be read (removed elsewhere, folder not chosen) keeps its tab and says so.
- Unsaved text is saved at once on leaving the page. If the file changed elsewhere meanwhile, the
  typed version is saved as a copy; nothing is overwritten.

## Left to the builder

Layout within the existing style, field names, wording.
