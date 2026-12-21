#!/usr/bin/env node
// M39.10: adds a release to packaging/appcast.xml, the feed Sparkle reads once a day. The zip is
// signed with sign_update and the owner's key in the login keychain (account margin), the signed
// length must match the file, and the release notes go in the item, so Sparkle needs no other page.
//
// node tools/appcast.mjs <zip> <version> <notes.md> [feed]
// SPARKLE_SIGN names a stand-in for sign_update, which tools/appcast.test.mjs uses.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const releases = "https://github.com/tayler-id/margin-releases/releases/download";
const signer = "build/DerivedData/SourcePackages/artifacts/sparkle/Sparkle/bin/sign_update";

export const emptyFeed = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">',
  "  <channel>",
  "    <title>Margin</title>",
  "  </channel>",
  "</rss>",
  "",
].join("\n");

const escaped = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** One line of the notes' Markdown as HTML: bold, code and links, with everything else escaped. */
function inline(text) {
  return escaped(text)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
}

/** The release notes' Markdown as the HTML Sparkle's window shows: paragraphs, ## headings and - lists. */
export function notesHTML(markdown) {
  const out = [];
  let list = false;
  for (const line of markdown.split("\n")) {
    const item = /^- (.*)$/.exec(line);
    if (!item && list) {
      out.push("</ul>");
      list = false;
    }
    if (item) {
      if (!list) out.push("<ul>");
      list = true;
      out.push(`<li>${inline(item[1])}</li>`);
    } else if (line.startsWith("## ")) out.push(`<h3>${inline(line.slice(3))}</h3>`);
    else if (line.trim() !== "" && !line.startsWith("```")) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push("</ul>");
  return `${out.join("\n")}\n`;
}

/** The feed with a release's item first, before every older one. */
export function withItem(feed, { version, date, notes, length, signature }) {
  if (feed.includes(`<sparkle:version>${version}</sparkle:version>`)) throw new Error(`appcast: ${version} is in the feed already`);
  const entry = [
    "    <item>",
    `      <title>Margin ${version}</title>`,
    `      <pubDate>${date}</pubDate>`,
    `      <sparkle:version>${version}</sparkle:version>`,
    `      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>`,
    "      <sparkle:minimumSystemVersion>26.0</sparkle:minimumSystemVersion>",
    `      <description><![CDATA[${notes}]]></description>`,
    `      <enclosure url="${releases}/v${version}/Margin-${version}.zip" length="${length}" type="application/octet-stream" sparkle:edSignature="${signature}"/>`,
    "    </item>",
  ].join("\n");
  const at = feed.indexOf("    <item>");
  const before = at >= 0 ? at : feed.indexOf("  </channel>");
  if (before < 0) throw new Error("appcast: the feed has no channel");
  return `${feed.slice(0, before)}${entry}\n${feed.slice(before)}`;
}

function main([zip, version, notesFile, feedFile = "packaging/appcast.xml"]) {
  if (!zip || !version || !notesFile) throw new Error("usage: node tools/appcast.mjs <zip> <version> <notes.md> [feed]");
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`appcast: ${version} is not a version such as 0.1.6`);
  const printed = execFileSync(process.env.SPARKLE_SIGN ?? signer, ["--account", "margin", zip], { encoding: "utf8" });
  const found = /sparkle:edSignature="([A-Za-z0-9+/]{86}==)" length="(\d+)"/.exec(printed);
  if (!found) throw new Error(`appcast: sign_update printed no signature and length: ${printed}`);
  const size = statSync(zip).size;
  if (Number(found[2]) !== size) throw new Error(`appcast: sign_update signed ${found[2]} bytes, but the zip has ${size}`);
  const feed = existsSync(feedFile) ? readFileSync(feedFile, "utf8") : emptyFeed;
  const date = new Date().toUTCString().replace("GMT", "+0000");
  writeFileSync(feedFile, withItem(feed, { version, date, notes: notesHTML(readFileSync(notesFile, "utf8")), length: size, signature: found[1] }));
  console.log(`appcast: ${feedFile} offers Margin ${version}, ${size} bytes`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
