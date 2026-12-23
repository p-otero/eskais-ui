# Escapes

Where the invoices app, moved to stages 0 and 1 only, still has code of its own.

- [selection] I had to keep the selected invoices in `useState` and turn the ids back into rows for `on` (`steps/01-actions/src/invoices-page.tsx:58`)
- [error-text] I had to word the bulk payment's result by hand, because the action's `success` text isn't handed back to `useMutation` (`steps/02-query-options/src/invoices-page.tsx:26`)
- [headless-gap] I had to tell TanStack Query that Node isn't a server in the headless test, because it schedules no refetch interval without a `window` (`steps/02-query-options/test/sync.node.test.ts:24`)
