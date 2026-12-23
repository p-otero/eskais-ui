import type { DataLabels } from "@eskais/app-sdk"

import { chipLabels, pageOfLabel, panelLabels, rangeLabel } from "@/components/ui/resource-kit"

/** A `ServerDataTable`'s words for the records `other` names, from the catalog. */
function tableLabels(labels: DataLabels, other: string) {
  return {
    errorTitle: labels.errorTitle(other),
    retry: labels.retry,
    emptyTitle: labels.empty(other),
    range: rangeLabel(labels),
    pageOf: pageOfLabel(labels),
    noResults: labels.noResults,
    loading: labels.loading,
    refreshing: labels.controls.refreshing,
    pageSize: labels.pageSize,
    pagination: () => labels.pagination(other),
    previousPage: labels.previousPage,
    nextPage: labels.nextPage,
    page: labels.page,
    loadMore: labels.loadMore,
    filters: () => labels.filters(other),
    searchPlaceholder: () => `${labels.search(other)}…`,
    chips: chipLabels(labels, other),
    panel: panelLabels(labels, other),
    selectRow: labels.selectRow,
    selectAll: labels.selectPage,
    totals: labels.totals,
  }
}

export { tableLabels }
