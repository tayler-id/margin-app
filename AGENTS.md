# Working on Margin

Read [Contributing](CONTRIBUTING.md) for setup and verification. Use a temporary notes folder for manual tests. The Mac UI tests take over the keyboard and mouse. Run them only on an idle test machine. Live provider checks may incur charges.

## Commands

| Target | Purpose |
| --- | --- |
| `make help` | Lists targets |
| `make bootstrap` | npm ci --ignore-scripts in web/, Playwright WebKit install, xcodegen generate |
| `make web` | Vite build into App/Resources/Web/ with bundle-hash.txt |
| `make build` | xcodegen generate plus a Debug build |
| `make check` | Tool tests, deps, typecheck, design and network lints, the live AI probe's typecheck, flavors doc staleness, Vitest, Playwright WebKit and Swift unit tests |
| `make pw` | Vite build, then Playwright WebKit, with ONLY=<spec file> to run one file |
| `make look` | Renders a note on the editor page headless into build/look/, no window on screen, NAME=<name> NOTE=<path> APPEARANCE=light\|dark WIDTH=<px> HEIGHT=<px> HIDE=1 WITHOUTMARKS=1 ROWS=<json> CARET=end\|<text> MODE=preview\|split COMMAND=<name> TYPE=<text> WAIT=<selector> |
| `make site-expand` | Builds and tests the website demo from Margin's SQL shorthand and Emmet modules |
| `make help-site` | Writes Margin Help as a static site into build/help-site/ for GitHub Pages, help.html as index.html with only the assets it loads |
| `make appcast` | Signs a release's zip with the owner's Sparkle key and puts it first in packaging/appcast.xml, ZIP=<path> VERSION=<x.y.z> NOTES=<notes.md> |
| `make help-look` | Renders Margin Help headless into build/help-look/, no window on screen, NAME=<name> PAGE=<slug> APPEARANCE=light,dark WIDTHS=<px,px> SEARCH=<words> |
| `make unit` | Swift unit tests only, with ONLY=<Class>, ONLY=<Class>/<test> or a comma list of them to narrow them and REPEAT=<n> to run them n times |
| `make agent-live` | The real app, helper, claude and codex against a temp folder, status item only, one small question to each agent |
| `make db-test` | A throwaway local PostgreSQL and MySQL with TLS for the drivers, outside make check, ONLY=<Class> to run one |
| `make rag-fixture` | Writes the M50.2 question set's 300 notes and labeled questions into tools/rag-fixture from its seed |
| `make rag-eval` | Runs the M50.2 question set over Ask About Notes' search and ? search on this Mac, prints recall@5, @10 and @20, MRR, nDCG@10 and excluded text into build/rag-eval.txt, then checks each answer's citation against the passages that would go |
| `make ai-live` | One real call to the on-device model, to Claude, OpenAI, Gemini or OpenRouter when its key's variable is set, such as OPENROUTER_API_KEY, which spends money, and to Ollama or LM Studio when one runs |
| `make native-commands` | Rewrites bridge/native-commands.json from the menu and the search field's keys |
| `make spec` | Runs the vendored CommonMark and cmark-gfm spec examples through the profiles and prints pass counts |
| `make e2e` | XCUITests, with ONLY=<testName> to run one test or ONLY=<Class> to run one class |
| `make e2e-shots` | Exports the screenshots the last make e2e run kept into build/e2e-shots/NAME/, each under its test's name for it |
| `make pdf-look` | PDF pages from the page renderer with a cover, a header and a footer, as PNGs in build/pdf-look/NAME/, no window |
| `make pdf-ua` | Each note in tools/pdf-ua-notes/ as a Tagged PDF into build/pdf-ua/, then veraPDF's PDF/UA-1 profile over them, no window, outside make check |
| `make soak` | Seeded random-action soak through the e2e harness, SEED=<n> MINUTES=<n> (30), with leaks; puts the panel on screen |
| `make fresh-clone` | Clone HEAD into a temp folder and run bootstrap, check, e2e and perf there; downloads and puts the panel on screen |
| `make perf` | Release build, every perf probe, rewrites docs/perf.md |
| `make phone` | The iPhone app (M37): builds it and runs its tests on the iOS simulator, which shows no window, with ONLY=<Class> or <Class>/<test> |
| `make phone-shot` | A picture of the iPhone app on a headless simulator, NAME=<name> APPEARANCE=light\|dark NOTE=<path> SETTINGS=1, into docs/evidence/shots/ |
| `make perf-page` | The page's own probes in headless WebKit, no screen, with ONLY=<file>.perf.ts to run one |
| `make perf-panel` | Panel open probe only |
| `make perf-app` | Cold launch, 10 MB open, idle CPU and memory probes on a Perf build, status item only, no panel |
| `make memory` | Footprint, vmmap and heap breakdown for the memory probe into build/memory/LABEL, with LABEL=<name> |
| `make perf-images` | Footprint of a note with ten images on the Perf build, BASELINE=1 without them; puts the panel on screen, no input |
| `make perf-search` | Search and index build probes on the 5,000-note corpus, no screen |
| `make corpus` | Seeded 5,000-note corpus in a temp folder, path printed |
| `make run` | Debug build launched against a temp notes folder |
| `make shot` | Panel-only screenshot into docs/evidence/shots/, NAME=<name> APPEARANCE=light\|dark MODE=edit\|split\|preview NOTE=<path> FIND=<query> COMMAND=<name> CARET=<text> EMPTY=1 FOLDER=<name> SEARCH=<text> WIDTH=<pt> AI=<reply> UPDATE=<version> MEANING=1 AUDIO=<path> |
| `make flavors-doc` | Regenerates docs/flavors.md from profiles.ts |
| `make bases-doc` | Regenerates docs/bases.md from syntax.ts |
| `make calc-doc` | Regenerates docs/calc.md from the calculation fixtures |
| `make schema-doc` | Regenerates docs/schema-abbreviations.md from the abbreviation fixtures and docs/schema-rules.md from the review rules |
| `make sql-live` | Runs the SQL Margin writes for SQLite and MySQL through a real one of each, on sockets in a temp folder and no port |
| `make pg-keywords` | Writes the words PostgreSQL reserves, from a throwaway server's pg_get_keywords(), into web/src/schema/reserved.json, on a socket in a temp folder and no port |
| `make review-live` | Runs each review rule's check query in a throwaway PostgreSQL, on a socket in a temp folder and no port |
| `make calc` | Prints each line of FILE=<path>, or of what you type, with the answer Margin's math gives it. LOCALE=de_DE for another region. No window |
| `make rates` | Downloads the ECB's daily exchange rates into web/src/calc/rates.json. The one build-time fetch the owner allowed; make check never runs it |
| `make release` | Release build signed with Developer ID and the hardened runtime, then tools/release-check.sh |
| `make package` | Packs the signed Release build into build/release/Margin-<version>.zip with its SHA-256, and checks a copy unpacked from it |
| `make notarize` | Sends the packed zip to Apple's notary service with the margin-notary profile, staples the app, packs it again and checks the copy with stapler and spctl |
| `make cask` | Writes build/release/margin.rb, the Homebrew cask, for the zip make package or make notarize left, with RELEASES=<url> as its URL's base |
| `make archive` | Builds build/release/Margin-<version>.xcarchive as a release, the one build whose title bar leaves out "(not released)", for the owner's Distribute click in Xcode |
| `make install` | Release build to /Applications, launch, launch at login |
