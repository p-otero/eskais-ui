# Escapes

Where the back office had to leave a `define*` and write code of its own.

- [approval-quorum] I had to count the approvals in the backend's approve route and answer 202 until a second manager approves an order above €10,000, because App SDK leaves an approval to the backend and only shows its reason (`server/backend.ts:52`)
- [approval-quorum] I had to keep an `approvedBy` field on the order so `can` refuses a second approval by the same manager, because the 202 says why the order waits, not who approved it (`src/admin/schemas.ts:32`)
- [time-in-state] I had to compute "waiting over two days" by hand because nothing knows how long a row has been in a state (`src/admin/sla.ts:4`)
- [computed-column] I had to give `submittedAt` a cell of my own with `withUi`, and its control again, because a cell replaces the field's formatting and gets its row untyped (`src/waiting-cell.tsx:9`)
