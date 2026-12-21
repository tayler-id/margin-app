import "../editor/editor.css";
import "../preview/preview.css";
import "./help.css";
import { createMarkdown } from "../flavors/profiles";
import { sanitize } from "../preview/sanitize";
import { anchorOf, headingsOf, type HelpPage, navOf, parsePage, routeOf, searchPages } from "./pages";

// The guide, read from help/pages/ at build time. The app shows it in its Help window, offline, and
// the same build is the public docs site.
const files = import.meta.glob("../../../help/pages/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const pages: HelpPage[] = Object.entries(files).map(([path, raw]) => parsePage(path.replace(/^.*\/|\.md$/g, ""), raw));
const nav = navOf(pages);
const order = nav.flatMap((section) => section.pages);
const md = createMarkdown("all");

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) if (value !== undefined) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const menu = element("button", { class: "help-menu", type: "button", "aria-expanded": "false", "aria-controls": "help-nav" }, "Pages");
const search = element("input", { type: "search", placeholder: "Search the guide", "aria-label": "Search Help", spellcheck: "false" });
const sidebar = element("nav", { class: "help-nav", id: "help-nav", "aria-label": "Pages" });
const content = element("main", { class: "help-page preview" });
const toc = element("aside", { class: "help-toc", "aria-label": "On this page" });
document.body.append(
  element("header", { class: "help-bar" }, menu, element("a", { class: "help-title", href: "#/" }, "Margin Help"), element("label", { class: "help-search" }, search, element("kbd", {}, "/"))),
  element("div", { class: "help-body" }, sidebar, element("div", { class: "help-main" }, content, toc)),
);

for (const section of nav) {
  const list = element("ul");
  for (const page of section.pages) list.append(element("li", {}, element("a", { href: `#/${page.slug}`, "data-slug": page.slug }, page.title)));
  sidebar.append(element("h2", {}, section.section), list);
}

function showPages(open: boolean): void {
  document.body.classList.toggle("help-nav-open", open);
  menu.setAttribute("aria-expanded", String(open));
}
menu.addEventListener("click", () => showPages(!document.body.classList.contains("help-nav-open")));

/** Links between pages are written as other.md#anchor and become routes. */
function linkPages(root: HTMLElement): void {
  for (const link of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = link.getAttribute("href") ?? "";
    const local = /^([\w-]+)\.md(?:#([\w-]+))?$/.exec(href);
    if (local) link.setAttribute("href", `#/${local[1]}${local[2] ? `/${local[2]}` : ""}`);
    else if (href.startsWith("#")) link.setAttribute("href", `#/${currentSlug}/${href.slice(1)}`);
  }
}

/** A page's "Good to know" and "Limits" parts, each a heading and what follows it to the next, go in a box. */
function boxNotes(root: HTMLElement): void {
  for (const heading of [...root.querySelectorAll("h2")]) {
    if (!/^(good to know|limits)$/i.test((heading.textContent ?? "").trim())) continue;
    const box = element("section", { class: "help-note" });
    heading.before(box);
    let next: ChildNode | null = heading;
    while (next && !(next instanceof HTMLHeadingElement && next.tagName === "H2" && next !== heading)) {
      const after: ChildNode | null = next.nextSibling;
      box.append(next);
      next = after;
    }
  }
}

/** A table wider than the page scrolls sideways in its own box instead of widening the page. */
function wrapTables(root: HTMLElement): void {
  for (const table of root.querySelectorAll("table")) {
    const box = element("div", { class: "help-table" });
    table.before(box);
    box.append(table);
  }
}

let currentSlug = "";
let marks: { heading: HTMLElement; link: HTMLAnchorElement }[] = [];

/** Marks in On this page the last part whose heading has scrolled up to the bar, or the last part at the page's end. */
function markLocation(): void {
  if (marks.length === 0) return;
  const line = (document.querySelector(".help-bar")?.getBoundingClientRect().bottom ?? 0) + 40;
  let current = marks[0];
  for (const mark of marks) if (mark.heading.getBoundingClientRect().top <= line) current = mark;
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = marks[marks.length - 1];
  for (const mark of marks) {
    if (mark === current) mark.link.setAttribute("aria-current", "location");
    else mark.link.removeAttribute("aria-current");
  }
}

let pending = false;
window.addEventListener(
  "scroll",
  () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      markLocation();
    });
  },
  { passive: true },
);

/** Scrolls the sidebar so the open page's link shows, a third of the way down, when it is out of sight. */
function revealInSidebar(link: HTMLAnchorElement): void {
  const top = link.offsetTop;
  const bottom = top + link.offsetHeight;
  if (top < sidebar.scrollTop || bottom > sidebar.scrollTop + sidebar.clientHeight) sidebar.scrollTop = top - sidebar.clientHeight / 3;
}

function showPage(slug: string, anchor: string): void {
  const page = pages.find((one) => one.slug === slug) ?? order[0];
  if (!page) return;
  currentSlug = page.slug;
  content.innerHTML = sanitize(md.render(page.body));
  content.prepend(element("p", { class: "help-kicker" }, page.section));
  for (const heading of content.querySelectorAll("h2")) heading.id = anchorOf(heading.textContent ?? "");
  boxNotes(content);
  wrapTables(content);
  // A list the page broke with a table goes on from its own number, as `4.` asks.
  for (const list of content.querySelectorAll<HTMLOListElement>("ol[start]")) list.style.counterReset = `step ${list.start - 1}`;
  linkPages(content);
  const at = order.indexOf(page);
  const previous = order[at - 1];
  const next = order[at + 1];
  const steps = element("nav", { class: "help-steps", "aria-label": "Previous and next" });
  if (previous) steps.append(element("a", { href: `#/${previous.slug}`, class: "help-previous" }, element("span", {}, "Previous"), previous.title));
  if (next) steps.append(element("a", { href: `#/${next.slug}`, class: "help-next" }, element("span", {}, "Next"), next.title));
  content.append(steps);
  toc.replaceChildren();
  marks = [];
  const headings = headingsOf(page.body);
  if (headings.length > 1) {
    const list = element("ul");
    for (const heading of headings) {
      const link = element("a", { href: `#/${page.slug}/${heading.id}` }, heading.text);
      const target = document.getElementById(heading.id);
      if (target) marks.push({ heading: target, link });
      list.append(element("li", {}, link));
    }
    toc.append(element("h2", {}, "On this page"), list);
  }
  let open: HTMLAnchorElement | undefined;
  for (const link of sidebar.querySelectorAll<HTMLAnchorElement>("a[data-slug]")) {
    if (link.dataset.slug === page.slug) {
      link.setAttribute("aria-current", "page");
      open = link;
    } else link.removeAttribute("aria-current");
  }
  if (open) revealInSidebar(open);
  showPages(false);
  document.title = `${page.title} - Margin Help`;
  const target = anchor ? document.getElementById(anchor) : null;
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
  markLocation();
}

function showResults(query: string): void {
  const hits = searchPages(pages, query);
  content.replaceChildren(element("h1", {}, hits.length ? `Results for "${query.trim()}"` : `No pages hold "${query.trim()}"`));
  const list = element("ul", { class: "help-results" });
  for (const hit of hits) {
    const anchor = hit.heading ? `/${anchorOf(hit.heading)}` : "";
    const section = pages.find((one) => one.slug === hit.slug)?.section ?? "";
    list.append(
      element(
        "li",
        {},
        element("p", { class: "help-hit-section" }, section),
        element("a", { href: `#/${hit.slug}${anchor}` }, hit.title, hit.heading ? element("span", {}, ` › ${hit.heading}`) : ""),
        element("p", { class: "help-hit-snippet" }, hit.snippet),
      ),
    );
  }
  content.append(list);
  toc.replaceChildren();
  marks = [];
  for (const link of sidebar.querySelectorAll("a[aria-current]")) link.removeAttribute("aria-current");
  window.scrollTo(0, 0);
}

function route(): void {
  const { slug, anchor } = routeOf(location.hash);
  search.value = "";
  showPage(slug, anchor);
}

search.addEventListener("input", () => (search.value.trim() ? showResults(search.value) : route()));
search.addEventListener("keydown", (event) => {
  if (event.key === "Enter") content.querySelector<HTMLAnchorElement>(".help-results a")?.click();
  if (event.key === "Escape") {
    search.value = "";
    route();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement !== search) {
    event.preventDefault();
    search.focus();
  }
  if (event.key === "Escape") showPages(false);
});
window.addEventListener("hashchange", route);
route();
