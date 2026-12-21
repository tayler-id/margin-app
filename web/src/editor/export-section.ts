import type { Command } from "@codemirror/view";
import type { MarkdownBundle } from "../bridge/protocol";
import { sectionToMove } from "./move-section";

/** What Export Section… asks of the page: the section's Markdown bundle, native to save it, and a notice. */
export interface SectionExportHost {
  bundle(text: string): MarkdownBundle;
  save(text: string, bundle: MarkdownBundle): void;
  notice(text: string): void;
}

let host: SectionExportHost | undefined;

export function connectSectionExport(next: SectionExportHost): void {
  host = next;
}

/** A heading as a file name. The Mac reads a slash as a folder and shows a colon as a slash, and a leading dot hides a file. */
export const sectionFileTitle = (heading: string): string => heading.replace(/[/:]/g, "-").replace(/^\.+/, "").trim() || "Section";

/**
 * Export Section… (M24.321): the caret's section as Move Section reads it, with its headings
 * raised so its own is the top one, goes to native with its Markdown bundle named for that heading.
 */
export const exportSection: Command = (view) => {
  if (!host) return false;
  const section = sectionToMove(view.state, view.state.selection.main.head);
  if (!section) {
    host.notice("Put the caret in a section under a heading to export it.");
    return true;
  }
  host.save(section.body, { ...host.bundle(section.body), title: sectionFileTitle(section.headings[0] ?? "") });
  return true;
};
