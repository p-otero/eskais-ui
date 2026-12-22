# Escapes

Where the tickets app, moved to stages 0 and 1 only, still has code of its own.

- [form-state] I had to keep the form's values and field errors in `useState`, because `useActionForm` needs a hook context these stages don't add (`steps/02-query/src/ticket-form.tsx:13`)
- [optimistic] I had to keep the toggle's optimistic state by hand, because `mutationOptionsOf` runs the action and leaves the cache to the app (`steps/02-query/src/ticket-row.tsx:9`)
