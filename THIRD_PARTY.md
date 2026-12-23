# Third-party software and data

Margin uses the following software and reference material. Each project retains its own license.

| Component | Source and notices |
| --- | --- |
| Global keyboard shortcuts | [KeyboardShortcuts](https://github.com/sindresorhus/KeyboardShortcuts) |
| Website display type | [Anton](https://github.com/googlefonts/AntonFont), [SIL Open Font License 1.1](docs/site/anton-OFL.txt) |
| Mac updates | [Sparkle](https://github.com/sparkle-project/Sparkle) |
| Editing and preview | [CodeMirror](https://codemirror.net/), [markdown-it](https://github.com/markdown-it/markdown-it), [DOMPurify](https://github.com/cure53/DOMPurify), [KaTeX](https://katex.org/), [Mermaid](https://mermaid.js.org/) and [Shiki](https://shiki.style/) |
| Code and document tools | [Prettier](https://prettier.io/), [Tree-sitter](https://tree-sitter.github.io/tree-sitter/), [Emmet](https://emmet.io/) and [Turndown](https://github.com/mixmark-io/turndown) |
| Markdown test examples | [Source versions and checksums](web/spec/SOURCES.md), [CommonMark license](web/spec/commonmark-LICENSE) and [cmark-gfm notices](web/spec/cmark-gfm-COPYING) |
| age interoperability tests | [C2SP test vectors and terms](vendor/age-testkit/README.md) |
| Currency conversions | [European Central Bank reference rates](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml). The [bundled snapshot](web/src/calc/rates.json) records its date and base currency. |

The [Swift package list](swift-packages.json) and [npm lockfile](web/package-lock.json) record dependency versions. The [notices bundled with the app](App/ThirdPartyNotices.txt) include license text from those dependencies.
