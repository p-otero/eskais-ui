# Escapes

Where the invoices app, moved off TanStack Query onto App SDK, still has code of its own, and where its tests still need a DOM.

- [server-message] I had to ask for the server's own message with `defineErrors` because by default the SDK words a refusal in its own text, and the app showed the server's sentence (`steps/03-archive-action/src/app.tsx:9`)
- [selection] I had to keep the selected invoices in `useState` because a bulk action's selection lives in `ResourceTable`, and the app keeps its own table (`steps/04-bulk-pay/src/invoices-page.tsx:22`)
- [error-text] I had to word the bulk payment's result by hand, because the action's `success` text isn't handed back to my own markup (`steps/04-bulk-pay/src/invoices-page.tsx:40`)
- [non-collection-read] I had to fetch the sync status by hand inside a count's `read` because it isn't a resource, and polling only comes with a resource (`steps/05-polling/src/sync-status.tsx:7`)
- [headless-gap] I had to tell TanStack Query that Node isn't a server in the headless test, because it schedules no refetch interval without a `window` and the count never polls (`steps/05-polling/test/sync.node.test.ts:27`)
