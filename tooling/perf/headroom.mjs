/** Perf: a size budget is what the item ships plus 1%, rounded up to 0.1 KB, so it can't creep back up unseen. */
export const withHeadroom = (kb) => Math.ceil(kb * 1.01 * 10) / 10
