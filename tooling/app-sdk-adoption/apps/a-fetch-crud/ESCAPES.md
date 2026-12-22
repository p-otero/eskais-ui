# Escapes

Where the tickets app, moved onto App SDK, still has code of its own where a piece could have done it, and where its tests still need a DOM.

- [url-param-order] I had to accept the view's order of URL parameters because it writes them in a fixed order (search first), not in the order the person set them, and no option keeps the app's (`steps/03-create/src/tickets-page.tsx:11`)
- [error-text] I had to classify and word the list's error by hand because `useResourceList` hands a `ServiceError`, and `useErrorText` wants the classified one (`steps/03-create/src/tickets-page.tsx:16`)
- [page-count] I had to work out the number of pages by hand from a `total` that may be exact, estimated or missing (`steps/03-create/src/tickets-page.tsx:18`)
- [form-state] I had to keep the form's values, pending state and errors in `useState` because `useResourceMutations` gives the call and nothing for a form of my own markup (`steps/03-create/src/ticket-form.tsx:12`)
- [server-message] I had to ask for the server's own message with `defineErrors` because by default the SDK words a 422 in its own text, and the form showed the server's sentence (`steps/03-create/src/app.tsx:11`)
- [error-text] I had to classify a failed toggle by hand to word it, because the mutation rejects with the raw failure (`steps/04-optimistic-toggle/src/ticket-row.tsx:13`)
- [headless-gap] I had to keep the optimistic toggle's test in the DOM because `useResourceMutations` has no headless controller in `createAppTest` (`steps/04-optimistic-toggle/src/ticket-row.tsx:7`)
- [headless-gap] I had to give each headless test an app of its own because `app.reset()` never settles while a view is attached to a router (`steps/02-resource-list/test/tickets.node.test.ts:19`)
