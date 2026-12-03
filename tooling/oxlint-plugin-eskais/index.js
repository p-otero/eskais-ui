import {
  iconButtonNeedsLabel,
  imageSize,
  noHoverFontWeight,
  noInlineIcons,
  noLayoutTransition,
  noMountGate,
  scrollArea,
  skeletonLineHeight,
  viewportUnits,
} from "../../registry/rules/eskais-oxlint-plugin.js"
import commentTags from "./comment-tags.js"

export default {
  meta: { name: "eskais" },
  rules: {
    "comment-tags": commentTags,
    "icon-button-needs-label": iconButtonNeedsLabel,
    "image-size": imageSize,
    "no-hover-font-weight": noHoverFontWeight,
    "no-inline-icons": noInlineIcons,
    "no-layout-transition": noLayoutTransition,
    "no-mount-gate": noMountGate,
    "scroll-area": scrollArea,
    "skeleton-line-height": skeletonLineHeight,
    "viewport-units": viewportUnits,
  },
}
