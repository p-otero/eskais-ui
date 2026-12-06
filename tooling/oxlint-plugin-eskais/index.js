import {
  actionLabel,
  actionOrder,
  floatingElevation,
  iconButtonNeedsLabel,
  imageSize,
  noHoverFontWeight,
  noIgnoredProps,
  noInlineIcons,
  noLayoutTransition,
  noMountGate,
  scrollArea,
  skeletonLineHeight,
  themeUtilities,
  viewportUnits,
} from "../../registry/rules/eskais-oxlint-plugin.js"
import commentTags from "./comment-tags.js"

export default {
  meta: { name: "eskais" },
  rules: {
    "action-label": actionLabel,
    "action-order": actionOrder,
    "comment-tags": commentTags,
    "floating-elevation": floatingElevation,
    "icon-button-needs-label": iconButtonNeedsLabel,
    "image-size": imageSize,
    "no-hover-font-weight": noHoverFontWeight,
    "no-ignored-props": noIgnoredProps,
    "no-inline-icons": noInlineIcons,
    "no-layout-transition": noLayoutTransition,
    "no-mount-gate": noMountGate,
    "scroll-area": scrollArea,
    "skeleton-line-height": skeletonLineHeight,
    "viewport-units": viewportUnits,
    "theme-utilities": themeUtilities,
  },
}
