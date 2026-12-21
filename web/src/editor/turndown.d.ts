// turndown and turndown-plugin-gfm ship without types. These declare the parts Margin calls.
declare module "turndown" {
  namespace TurndownService {
    interface Options {
      headingStyle?: "setext" | "atx";
      hr?: string;
      bulletListMarker?: "-" | "+" | "*";
      codeBlockStyle?: "indented" | "fenced";
      fence?: "```" | "~~~";
      emDelimiter?: "_" | "*";
      strongDelimiter?: "__" | "**";
      br?: string;
    }
    type Filter = string | string[] | ((node: HTMLElement, options: Options) => boolean);
    interface Rule {
      filter: Filter;
      replacement: (content: string, node: HTMLElement, options: Options) => string;
    }
    type Plugin = (service: TurndownService) => void;
  }
  class TurndownService {
    constructor(options?: TurndownService.Options);
    addRule(key: string, rule: TurndownService.Rule): this;
    remove(filter: TurndownService.Filter): this;
    use(plugins: TurndownService.Plugin | TurndownService.Plugin[]): this;
    turndown(input: string | Node): string;
    /** Escapes Markdown's marks in an element's text. Turndown's README says to replace it to change what is escaped. */
    escape(text: string): string;
  }
  export default TurndownService;
}

declare module "turndown-plugin-gfm" {
  import type TurndownService from "turndown";
  export const highlightedCodeBlock: TurndownService.Plugin;
  export const taskListItems: TurndownService.Plugin;
}
