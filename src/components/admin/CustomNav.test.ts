import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CustomNav } from "./CustomNav.tsx";

describe("CustomNav", () => {
  it("renders an icon for every admin navigation link", () => {
    const markup = renderToStaticMarkup(createElement(CustomNav));
    const links = markup.match(/<a\b/g) ?? [];
    const buttons = markup.match(/<button\b/g) ?? [];
    const icons = markup.match(/<svg\b/g) ?? [];

    assert.equal(links.length, 11);
    assert.equal(buttons.length, 1);
    assert.equal(icons.length, links.length + buttons.length);
    assert.match(markup, /href="\/admin\/collections\/users"/);
    assert.match(markup, /href="\/admin\/collections\/themes"/);
    assert.match(markup, /href="\/admin\/icones"/);
    assert.match(markup, /<button[^>]*type="button"[^>]*>.*Sair da conta/);
    assert.doesNotMatch(markup, /href="\/admin\/logout"/);
  });
});
