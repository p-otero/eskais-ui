# Escapes

Where the workspace's billing had to leave a `define*` and write code of its own.

- [non-collection-read] I had to give the one subscription a made-up id because a resource is a collection: nothing reads a single record at `/api/subscription` (`src/billing/resources.ts:87`)
- [singleton-record] I had to lay out the plan's card by hand because a record page sits under its resource's list, which a single subscription doesn't have (`src/plan-screen.tsx:9`)
- [quota-usage] I had to combine the plan's limits with two counts by hand because nothing compares a usage with a limit read from another record; a metric's `target` is a constant (`src/billing/use-quota.ts:11`)
- [quota-usage] I had to word "3 of 3" in the meter by hand because a count has no limit to show against (`src/usage-screen.tsx:12`)
- [async-rule] I had to hide the invitation and explain why by hand because a capability or a permission is synchronous and can't wait for a count (`src/members-screen.tsx:10`)
- [quota-gate] I had to write the invitation as an action that calls `create` because the list's own create button can't be turned off by a quota (`src/billing/resources.ts:105`)
- [async-rule] I had to leave the downgrade check to the server because an action's input check can't read the workspace's usage (`src/billing/resources.ts:96`)
- [headless-gap] I had to keep the quota tests in the DOM because `useQuota` composes three hooks, and a hook of my own has no headless form unless I write it as a `defineController` (`src/billing/use-quota.ts:11`)
