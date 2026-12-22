import { afterEach, describe, expect, test } from "vitest"

import { accessibleName } from "../src/agent-check"

function nameOf(html: string, selector = "#control"): string {
  document.body.innerHTML = html
  const el = document.querySelector(selector)
  if (el === null) throw new Error(`no ${selector}`)
  return accessibleName(el)
}

afterEach(() => {
  document.body.innerHTML = ""
})

describe("accessibleName, as the agent check reads it", () => {
  test("aria-labelledby, from hidden text, an aria-label and several targets", () => {
    expect(nameOf('<span id="a" hidden>Archive</span><button id="control" aria-labelledby="a"></button>')).toBe(
      "Archive",
    )
    expect(nameOf('<span id="a" aria-label="Sync now"></span><button id="control" aria-labelledby="a"></button>')).toBe(
      "Sync now",
    )
    expect(
      nameOf(
        '<span id="a">Delete</span><span id="b">Atlas</span><button id="control" aria-labelledby="a b">x</button>',
      ),
    ).toBe("Delete Atlas")
  })

  test("aria-labelledby wins over aria-label, which wins over the content", () => {
    expect(
      nameOf('<span id="a">First</span><button id="control" aria-labelledby="a" aria-label="Second">Third</button>'),
    ).toBe("First")
    expect(nameOf('<button id="control" aria-label="Second">Third</button>')).toBe("Second")
    expect(nameOf('<button id="control" aria-labelledby="missing" aria-label="Second"></button>')).toBe("Second")
  })

  test("a <label for> and a wrapping <label>, on an input and on a button with a control's role", () => {
    expect(nameOf('<label for="control">Project name</label><input id="control">')).toBe("Project name")
    expect(nameOf('<label>Email <input id="control" type="email"></label>')).toBe("Email")
    expect(
      nameOf('<label for="control">Sync</label><button id="control" role="switch" aria-checked="false"></button>'),
    ).toBe("Sync")
    expect(nameOf('<label><button id="control" role="checkbox" aria-checked="false"></button> Notify me</label>')).toBe(
      "Notify me",
    )
  })

  test("a wrapping <label> doesn't name an element that can't be labelled", () => {
    expect(nameOf('<label><span id="control" role="checkbox" aria-checked="false"></span> Notify me</label>')).toBe("")
  })

  test("visually hidden text counts; aria-hidden, hidden and display: none content doesn't", () => {
    expect(
      nameOf(
        '<button id="control"><span class="sr-only" style="position:absolute;clip:rect(0 0 0 0)">Refresh</span></button>',
      ),
    ).toBe("Refresh")
    expect(
      nameOf(
        '<button id="control"><span aria-hidden="true">x</span><span hidden>y</span><span style="display:none">z</span>Close</button>',
      ),
    ).toBe("Close")
  })

  test("an image's alt and a child's aria-label name a button from its content", () => {
    expect(nameOf('<button id="control"><img alt="Settings" src="data:,"></button>')).toBe("Settings")
    expect(nameOf('<button id="control"><svg aria-label="Search"></svg></button>')).toBe("Search")
    expect(nameOf('<button id="control">Inbox <span>5</span></button>')).toBe("Inbox 5")
  })

  test("an input button's value, an image input's alt, then title and placeholder", () => {
    expect(nameOf('<input id="control" type="submit" value="Save">')).toBe("Save")
    expect(nameOf('<input id="control" type="image" alt="Go" src="data:,">')).toBe("Go")
    expect(nameOf('<input id="control" title="Filter" placeholder="Type">')).toBe("Filter")
    expect(nameOf('<input id="control" placeholder="Search">')).toBe("Search")
  })

  test("a text field's own value or text isn't its name", () => {
    expect(nameOf('<input id="control" value="Atlas">')).toBe("")
    expect(nameOf('<div id="control" role="textbox" contenteditable="true">Draft</div>')).toBe("")
  })

  test("a control without any is unnamed", () => {
    expect(nameOf('<button id="control"><svg aria-hidden="true"></svg></button>')).toBe("")
  })
})
