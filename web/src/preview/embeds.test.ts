// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { loneEmbed } from "./embeds";

const paragraph = (html: string): Element => {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  const first = holder.firstElementChild;
  if (!first) throw new Error(`no element in ${html}`);
  return first;
};

test("a paragraph that holds only a note embed names its target, spaces aside", () => {
  expect(loneEmbed(paragraph('<p><a class="wikilink embed" href="#" data-target="Plan#Light">Plan &gt; Light</a></p>'))).toBe("Plan#Light");
  expect(loneEmbed(paragraph('<p>\n <a class="wikilink embed" href="#" data-target="Plan">Plan</a> \n</p>'))).toBe("Plan");
});

test("words beside it, a plain wikilink, an image embed, or another element name none", () => {
  expect(loneEmbed(paragraph('<p>see <a class="wikilink embed" href="#" data-target="Plan">Plan</a></p>'))).toBeNull();
  expect(loneEmbed(paragraph('<p><a class="wikilink" href="#" data-target="Plan">Plan</a></p>'))).toBeNull();
  expect(loneEmbed(paragraph('<p><img class="embed" src="margin-file:///pier.png" alt="pier.png"></p>'))).toBeNull();
  expect(loneEmbed(paragraph('<p><a class="wikilink embed" href="#" data-target="A">A</a><a class="wikilink embed" href="#" data-target="B">B</a></p>'))).toBeNull();
  expect(loneEmbed(paragraph('<div><a class="wikilink embed" href="#" data-target="Plan">Plan</a></div>'))).toBeNull();
});
