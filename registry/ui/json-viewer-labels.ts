import type { JsonSyntaxError } from "@/components/ui/json-viewer-edit"
import { JsonKind, type JsonNode } from "@/components/ui/json-viewer-model"

type JsonViewerLabels = {
  search: string
  /** Read in the search field while it's empty. */
  searchPlaceholder: string
  /** "2 / 5": the match selected and how many there are. */
  matches: (current: number, total: number) => string
  noMatches: string
  previousMatch: string
  nextMatch: string
  copyPath: string
  copyValue: string
  copied: string
  /** Shown in place of the rows of an object or array that holds nothing. */
  empty: string
  /** Read after a value's row: "string", "3 items". */
  kind: (node: JsonNode) => string
  /** Names the switch between the tree and the text. */
  mode: string
  tree: string
  text: string
  /** Names the editor of the text mode. */
  textEditor: string
  /** Says where the text stops being JSON. */
  syntaxError: (error: JsonSyntaxError) => string
  /** Names the bar of edit buttons. */
  editBar: string
  edit: string
  rename: string
  add: string
  /** The menu that changes a value's kind. */
  changeKind: string
  kinds: Record<JsonKind, string>
  moveUp: string
  moveDown: string
  remove: string
  /** What a person is asked to confirm before an agent removes an entry. */
  removing: string
  undo: string
  redo: string
  /** Names the field that edits a value. */
  valueField: (node: JsonNode) => string
  /** Names the field that renames a key. */
  keyField: (node: JsonNode) => string
  /** The key a new entry of an object starts with; "key 2" and so on when it's taken. */
  newKey: string
  duplicateKey: (key: string) => string
  invalidNumber: string
}

const jsonViewerLabels: JsonViewerLabels = {
  search: "Find in JSON",
  searchPlaceholder: "Find a key or value",
  matches: (current, total) => `${String(current)} / ${String(total)}`,
  noMatches: "0 / 0",
  previousMatch: "Previous match",
  nextMatch: "Next match",
  copyPath: "Copy path",
  copyValue: "Copy value",
  copied: "Copied",
  empty: "No entries",
  kind: (node) =>
    node.kind === JsonKind.object || node.kind === JsonKind.array
      ? `${node.kind}, ${String(node.size)} ${node.size === 1 ? "entry" : "entries"}`
      : node.kind,
  mode: "View",
  tree: "Tree",
  text: "Text",
  textEditor: "JSON text",
  syntaxError: (error) => `Not valid JSON at line ${String(error.line)}, column ${String(error.column)}`,
  editBar: "Edit JSON",
  edit: "Edit value",
  rename: "Rename key",
  add: "Add entry",
  changeKind: "Change type",
  kinds: {
    object: "Object",
    array: "Array",
    string: "String",
    number: "Number",
    boolean: "Boolean",
    null: "Null",
  },
  moveUp: "Move up",
  moveDown: "Move down",
  remove: "Remove entry",
  removing: "Removes an entry from the JSON",
  undo: "Undo",
  redo: "Redo",
  valueField: (node) => `Value of ${node.path}`,
  keyField: (node) => `Key of ${node.path}`,
  newKey: "key",
  duplicateKey: (key) => `"${key}" is already a key here`,
  invalidNumber: "Enter a number",
}

export { jsonViewerLabels }
export type { JsonViewerLabels }
