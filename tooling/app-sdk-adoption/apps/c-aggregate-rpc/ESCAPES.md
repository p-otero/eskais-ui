# Escapes

Where the projects app, with one aggregated payload and RPC calls, still has code of its own after moving onto App SDK, and where its tests still need a DOM.

- [first-paint-script] I had to keep a hand-written script in the page that reads App SDK's stored appearance before the app loads, because nothing ships that script (`steps/01-appearance/index.html:7`)
- [non-collection-read] I had to keep the read of the whole state, with its ETag and 304, by hand because a resource is a collection behind one endpoint each, and nothing reads one payload for the page (`steps/04-rpc-actions/src/api.ts:9`)
- [draft-restore] I had to put a stored draft back in an effect of my own because `useDraft` only offers it, after its `load()`: the card can show for a moment with the field empty, so the reload test waits for the text (`steps/03-drafts/src/use-update-draft.ts:9`)
- [rpc-error-body] I had to build a `ServiceFailure` by hand for a refusal the server answers as `{ error }` with a 200, because no error format reads it (`steps/04-rpc-actions/src/actions.ts:16`)
- [headless-gap] I had to keep the draft's test in the DOM because `useDraft` has no headless controller in `createAppTest`, and Node has no `localStorage` (`steps/03-drafts/src/use-update-draft.ts:8`)
- [headless-gap] I had to keep the dark mode's test in the DOM because the appearance writes to `localStorage` and the `<html>` element (`steps/01-appearance/src/appearance.ts:6`)
