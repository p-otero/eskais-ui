import { expect, test } from "vitest"

import {
  applyEdit,
  convertValue,
  emptyLike,
  freeKey,
  isJson,
  parseJsonText,
  remapPath,
  type JsonEdit,
} from "@/components/ui/json-viewer-edit"
import { JsonKind, indexJson, parsePath, pathOf } from "@/components/ui/json-viewer-model"

const doc = {
  id: 7,
  tags: ["a", "b", "c"],
  user: { name: "Ada", "e-mail": "ada@example.com" },
}

const valueOf = (edit: JsonEdit, root: unknown = doc, at?: number) => {
  const result = applyEdit(root, edit, at)
  if ("error" in result) throw new Error(result.error.code)
  return result
}
const errorOf = (edit: JsonEdit) => {
  const result = applyEdit(doc, edit)
  return "error" in result ? result.error : null
}

test("paths parse to keys and back, quoted keys included", () => {
  expect(parsePath('$.user["e-mail"]')).toEqual(["user", "e-mail"])
  expect(parsePath("tags[2]")).toEqual(["tags", 2])
  expect(parsePath("$")).toEqual([])
  expect(parsePath("$.a..b")).toBeUndefined()
  expect(pathOf(["user", "e-mail"])).toBe('$.user["e-mail"]')
  expect(pathOf(["tags", 0])).toBe("$.tags[0]")
})

test("set replaces a value and shares everything else", () => {
  const { value, path } = valueOf({
    operation: "set",
    path: ["user", "name"],
    value: "Grace",
  })
  expect(value).toEqual({ ...doc, user: { ...doc.user, name: "Grace" } })
  expect(path).toBe("$.user.name")
  expect((value as typeof doc).tags).toBe(doc.tags)
  expect(errorOf({ operation: "set", path: ["nope"], value: 1 })).toEqual({
    code: "missing",
    path: "$.nope",
  })
  expect(errorOf({ operation: "set", path: ["id"], value: Number.NaN })).toEqual({ code: "not-json" })
  expect(valueOf({ operation: "set", path: [], value: [1] }).value).toEqual([1])
})

test("insert adds a key or an item, refuses a taken key and an index out of range", () => {
  expect(valueOf({ operation: "insert", path: ["tags"], key: 1, value: "x" }).value).toMatchObject({
    tags: ["a", "x", "b", "c"],
  })
  const placed = valueOf({ operation: "insert", path: ["user"], key: "age", value: 36 }, doc, 1)
  expect(Object.keys((placed.value as typeof doc).user)).toEqual(["name", "age", "e-mail"])
  expect(placed.path).toBe("$.user.age")
  expect(errorOf({ operation: "insert", path: ["user"], key: "name", value: 1 })).toEqual({
    code: "duplicate-key",
    key: "name",
  })
  expect(errorOf({ operation: "insert", path: ["tags"], key: 9, value: 1 })).toEqual({
    code: "out-of-range",
    index: 9,
    size: 3,
  })
  expect(errorOf({ operation: "insert", path: ["id"], key: "x", value: 1 })).toEqual({
    code: "not-container",
    path: "$.id",
    kind: "number",
  })
})

test("remove, rename and move keep the order of the rest", () => {
  expect(valueOf({ operation: "remove", path: ["tags", 0] }).value).toMatchObject({ tags: ["b", "c"] })
  expect(Object.keys(valueOf({ operation: "remove", path: ["id"] }).value as object)).toEqual(["tags", "user"])
  expect(errorOf({ operation: "remove", path: [] })).toEqual({ code: "root" })
  const renamed = valueOf({
    operation: "rename",
    path: ["user", "name"],
    key: "first",
  })
  expect(Object.keys((renamed.value as { user: object }).user)).toEqual(["first", "e-mail"])
  expect(errorOf({ operation: "rename", path: ["user", "name"], key: "e-mail" })).toEqual({
    code: "duplicate-key",
    key: "e-mail",
  })
  expect(valueOf({ operation: "move", path: ["tags", 0], index: 2 }).value).toMatchObject({ tags: ["b", "c", "a"] })
  expect(errorOf({ operation: "move", path: ["tags", 0], index: 3 })).toEqual({
    code: "out-of-range",
    index: 3,
    size: 3,
  })
  expect(errorOf({ operation: "move", path: ["user", "name"], index: 0 })?.code).toBe("not-array")
})

test("a kind change keeps what it can", () => {
  expect(convertValue("42", JsonKind.number)).toBe(42)
  expect(convertValue("forty", JsonKind.number)).toBe(0)
  expect(convertValue(true, JsonKind.number)).toBe(1)
  expect(convertValue(3, JsonKind.string)).toBe("3")
  expect(convertValue(null, JsonKind.string)).toBe("")
  expect(convertValue({ a: 1 }, JsonKind.string)).toBe('{"a":1}')
  expect(convertValue("false", JsonKind.boolean)).toBe(false)
  expect(convertValue("yes", JsonKind.boolean)).toBe(true)
  expect(convertValue(["x", "y"], JsonKind.object)).toEqual({ 0: "x", 1: "y" })
  expect(convertValue({ a: 1, b: 2 }, JsonKind.array)).toEqual([1, 2])
  expect(convertValue("solo", JsonKind.array)).toEqual(["solo"])
  expect(convertValue(5, JsonKind.null)).toBeNull()
  expect(valueOf({ operation: "convert", path: ["id"], kind: JsonKind.string }).value).toMatchObject({ id: "7" })
})

test("new entries take a free key and an empty value of their siblings' kind", () => {
  expect(freeKey({ key: 1, "key 2": 2 }, "key")).toBe("key 3")
  expect(emptyLike(JsonKind.number)).toBe(0)
  expect(emptyLike(undefined)).toBe("")
  expect(isJson({ a: [1, "x", null, true] })).toBe(true)
  expect(isJson({ a: undefined })).toBe(false)
})

test("open and selected paths follow an edit", () => {
  expect(remapPath("$.tags[2]", { operation: "remove", path: ["tags", 0] })).toBe("$.tags[1]")
  expect(remapPath("$.tags[0]", { operation: "remove", path: ["tags", 0] })).toBeNull()
  expect(
    remapPath("$.tags[1]", {
      operation: "insert",
      path: ["tags"],
      key: 0,
      value: 1,
    }),
  ).toBe("$.tags[2]")
  expect(
    remapPath("$.user.name", {
      operation: "rename",
      path: ["user", "name"],
      key: "first name",
    }),
  ).toBe('$.user["first name"]')
  expect(remapPath("$.tags[0]", { operation: "move", path: ["tags", 0], index: 2 })).toBe("$.tags[2]")
  expect(remapPath("$.tags[2]", { operation: "move", path: ["tags", 0], index: 2 })).toBe("$.tags[1]")
  expect(remapPath("$.id", { operation: "remove", path: ["tags", 0] })).toBe("$.id")
})

test("text that isn't JSON says where it breaks", () => {
  expect(parseJsonText('{"a": [1, 2]}')).toEqual({ value: { a: [1, 2] } })
  expect(parseJsonText('{\n  "a": 1,\n  "b": tru\n}')).toEqual({
    error: { line: 3, column: 8, offset: 19 },
  })
  expect(parseJsonText('{"a": 1,}')).toMatchObject({
    error: { line: 1, column: 9 },
  })
  expect(parseJsonText("[1, 2")).toMatchObject({
    error: { line: 1, column: 6 },
  })
  expect(parseJsonText('"\\x"')).toMatchObject({
    error: { line: 1, column: 1 },
  })
})

test("an index after an edit keeps the rows the edit didn't reach", () => {
  const before = indexJson(doc)
  const { value } = valueOf({
    operation: "set",
    path: ["user", "name"],
    value: "Grace",
  })
  const after = indexJson(value, before)
  expect(after.nodes.get("$.tags")).toBe(before.nodes.get("$.tags"))
  expect(after.nodes.get("$.tags[1]")).toBe(before.nodes.get("$.tags[1]"))
  expect(after.nodes.get('$.user["e-mail"]')).toBe(before.nodes.get('$.user["e-mail"]'))
  expect(after.nodes.get("$.user.name")).not.toBe(before.nodes.get("$.user.name"))
  expect(after.order).toEqual(before.order)
  expect(after.items[0]).toBe(before.items[0])
})
