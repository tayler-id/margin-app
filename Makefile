# Every command the loop runs. Logic longer than a line lives in tools/.

# /usr/local/bin/node here is the Automic Vault launcher, which cannot load native addons.
NODE_DIR ?= $(HOME)/.local/node/bin
export PATH := $(NODE_DIR):$(PATH)
export npm_config_cache := $(CURDIR)/web/.cache/npm
export PLAYWRIGHT_BROWSERS_PATH := $(CURDIR)/web/.cache/ms-playwright

MARGIN_GIT_SHA := $(shell tools/git-sha.sh)
XCODEBUILD = xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData MARGIN_GIT_SHA=$(MARGIN_GIT_SHA)

# A unit test that hangs, as printing a WKWebView on the main thread once did, fails after 2 minutes instead of stalling.
TEST_LIMITS = -test-timeouts-enabled YES -default-test-execution-time-allowance 120

pending = @echo "make $@: not built yet, lands in $(1) (docs/PLAN.md)" >&2; exit 1

.PHONY: help bootstrap web build check pw unit ai-live agent-live db-test native-commands spec e2e e2e-shots soak fresh-clone release package notarize cask perf perf-page perf-panel perf-app perf-images perf-search corpus run shot flavors-doc bases-doc calc-doc schema-doc sql-live review-live pg-keywords calc rates archive install phone phone-shot pdf-ua

help: ## Lists targets
	@awk -F':.*## ' '/^[a-z0-9-]+:.*## /{printf "%-12s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

bootstrap: ## npm ci --ignore-scripts in web/, Playwright WebKit install, xcodegen generate
	cd web && npm ci --ignore-scripts --no-audit --no-fund
	cd web && npx playwright install webkit
	xcodegen generate --quiet

web: ## Vite build into App/Resources/Web/ with bundle-hash.txt
	cd web && npx vite build --logLevel warn
	@echo "make web: bundle $$(cat App/Resources/Web/bundle-hash.txt)"

build: ## xcodegen generate plus a Debug build
	xcodegen generate --quiet
	$(XCODEBUILD) -configuration Debug build

check: ## Tool tests, deps, typecheck, design and network lints, the live AI probe's typecheck, flavors doc staleness, Vitest, Playwright WebKit and Swift unit tests
	node tools/plant.mjs --check-clean
	node --test 'tools/*.test.mjs'
	node tools/check-deps.mjs
	node tools/lint-design.mjs
	node tools/lint-network.mjs
	swiftc -swift-version 6 -parse-as-library -typecheck $(AI_LIVE_SOURCES)
	cd web && npx tsc --noEmit -p .
	cd web && npx tsc --noEmit -p e2e
	cd web && npx vitest run
	$(MAKE) --no-print-directory web
	cd web && npx playwright test
	xcodegen generate --quiet
	$(XCODEBUILD) -configuration Debug test -only-testing:AppTests $(TEST_LIMITS)
	tools/stale-bundle-test.sh

pw: ## Vite build, then Playwright WebKit, with ONLY=<spec file> to run one file
	$(MAKE) --no-print-directory web
	cd web && npx playwright test $(ONLY)

look: ## Renders a note on the editor page headless into build/look/, no window on screen, NAME=<name> NOTE=<path> APPEARANCE=light|dark WIDTH=<px> HEIGHT=<px> HIDE=1 WITHOUTMARKS=1 ROWS=<json> CARET=end|<text> MODE=preview|split COMMAND=<name> TYPE=<text> WAIT=<selector>
	$(MAKE) --no-print-directory web
	mkdir -p build/look
	cd web && LOOK_MODE=$(MODE) LOOK_CARET='$(CARET)' LOOK_COMMAND=$(COMMAND) LOOK_TYPE='$(TYPE)' LOOK_WAIT='$(WAIT)' LOOK_ROWS=$(if $(ROWS),$(abspath $(ROWS))) LOOK_HIDE=$(HIDE) LOOK_WITHOUT=$(WITHOUTMARKS) LOOK_NAME=$(or $(NAME),look) LOOK_NOTE=$(abspath $(or $(NOTE),tools/shot-notes/Showcase.md)) LOOK_APPEARANCE=$(or $(APPEARANCE),light) LOOK_WIDTH=$(or $(WIDTH),512) LOOK_HEIGHT=$(or $(HEIGHT),900) LOOK_OUT=$(abspath build/look) npx playwright test --config=playwright.look.config.ts e2e/page.look.ts

.PHONY: site-expand
site-expand: ## Build and test the website demo of SQL shorthand and Emmet
	cd web && node demo/build.mjs && node --test demo/expand.test.mjs

help-site: ## Writes Margin Help as a static site into build/help-site/ for GitHub Pages, help.html as index.html with only the assets it loads
	$(MAKE) --no-print-directory web
	python3 tools/help-site.py App/Resources/Web build/help-site packaging/appcast.xml

appcast: ## Signs a release's zip with the owner's Sparkle key and puts it first in packaging/appcast.xml, ZIP=<path> VERSION=<x.y.z> NOTES=<notes.md>
	node tools/appcast.mjs $(ZIP) $(VERSION) $(NOTES)

help-look: ## Renders Margin Help headless into build/help-look/, no window on screen, NAME=<name> PAGE=<slug> APPEARANCE=light,dark WIDTHS=<px,px> SEARCH=<words>
	$(MAKE) --no-print-directory web
	mkdir -p build/help-look
	cd web && HELP_LOOK_NAME=$(or $(NAME),help) HELP_LOOK_PAGE=$(or $(PAGE),install) HELP_LOOK_APPEARANCE='$(APPEARANCE)' HELP_LOOK_WIDTHS='$(WIDTHS)' HELP_LOOK_SEARCH='$(SEARCH)' HELP_LOOK_OUT=$(abspath build/help-look) npx playwright test --config=playwright.look.config.ts e2e/help.look.ts

comma := ,

unit: ## Swift unit tests only, with ONLY=<Class>, ONLY=<Class>/<test> or a comma list of them to narrow them and REPEAT=<n> to run them n times
	xcodegen generate --quiet
	$(XCODEBUILD) -configuration Debug test $(if $(ONLY),$(foreach only,$(subst $(comma), ,$(ONLY)),-only-testing:AppTests/$(only)),-only-testing:AppTests)$(if $(REPEAT), -test-iterations $(REPEAT)) $(TEST_LIMITS)

agent-live: ## The real app, helper, claude and codex against a temp folder, status item only, one small question to each agent
	tools/agent-live.sh

db-test: ## A throwaway local PostgreSQL and MySQL with TLS for the drivers, outside make check, ONLY=<Class> to run one
	ONLY=$(ONLY) tools/db-test.sh

# The live AI probe's sources. make check typechecks them, so a type the probe needs never goes missing unseen.
AI_LIVE_SOURCES = App/AI/AIProvider.swift App/AI/AISplitter.swift App/AI/OnDeviceProvider.swift App/AI/SSEParser.swift App/AI/KeychainStore.swift App/AI/ClaudeProvider.swift App/AI/ChatCompletions.swift App/AI/HostedProviders.swift App/Notes/Model.swift App/AI/Chat.swift tools/ai-live.swift

rag-fixture: ## Writes the M50.2 question set's 300 notes and labeled questions into tools/rag-fixture from its seed
	node tools/rag-fixture.mjs

rag-eval: ## Runs the M50.2 question set over Ask About Notes' search and ? search on this Mac, prints recall@5, @10 and @20, MRR, nDCG@10 and excluded text into build/rag-eval.txt, then checks each answer's citation against the passages that would go
	mkdir -p build
	TEST_RUNNER_RAG_EVAL=1 $(XCODEBUILD) -configuration Debug test -only-testing:AppTests/RagEvalTests/testTheQuestionSet $(TEST_LIMITS) > build/rag-eval.log 2>&1 || (tail -30 build/rag-eval.log; exit 1)
	cat build/rag-eval.txt
	rm -f build/rag-citations.txt
	cd web && RAG_EVAL=1 npx vitest run src/ai/rag-citations.test.ts > ../build/rag-citations.log 2>&1 || (tail -30 ../build/rag-citations.log; exit 1)
	cat build/rag-citations.txt

ai-live: ## One real call to the on-device model, to Claude, OpenAI, Gemini or OpenRouter when its key's variable is set, such as OPENROUTER_API_KEY, which spends money, and to Ollama or LM Studio when one runs
	mkdir -p build/ai-live
	swiftc -swift-version 6 -parse-as-library $(AI_LIVE_SOURCES) -o build/ai-live/run
	build/ai-live/run

native-commands: ## Rewrites bridge/native-commands.json from the menu and the search field's keys
	TEST_RUNNER_UPDATE_NATIVE_COMMANDS=1 $(MAKE) unit ONLY=ShortcutSheetTests/testTheSnapshotIsWhatNativePublishes

spec: ## Runs the vendored CommonMark and cmark-gfm spec examples through the profiles and prints pass counts
	cd web && npx vitest run src/flavors/spec.test.ts --silent=false

e2e: ## XCUITests, with ONLY=<testName> to run one test or ONLY=<Class> to run one class
	MARGIN_GIT_SHA=$(MARGIN_GIT_SHA) ONLY=$(ONLY) tools/e2e.sh

e2e-shots: ## Exports the screenshots the last make e2e run kept into build/e2e-shots/NAME/, each under its test's name for it
	tools/e2e-shots.sh $(NAME)

pdf-look: ## PDF pages from the page renderer with a cover, a header and a footer, as PNGs in build/pdf-look/NAME/, no window
	xcodegen generate --quiet
	rm -rf build/pdf-look.xcresult
	$(XCODEBUILD) -configuration Debug test -only-testing:AppTests/PDFLookTests -resultBundlePath build/pdf-look.xcresult $(TEST_LIMITS)
	tools/e2e-shots.sh $(NAME) build/pdf-look.xcresult build/pdf-look

pdf-ua: ## Each note in tools/pdf-ua-notes/ as a Tagged PDF into build/pdf-ua/, then veraPDF's PDF/UA-1 profile over them, no window, outside make check
	tools/pdf-ua.sh

soak: ## Seeded random-action soak through the e2e harness, SEED=<n> MINUTES=<n> (30), with leaks; puts the panel on screen
	MARGIN_GIT_SHA=$(MARGIN_GIT_SHA) SEED=$(SEED) MINUTES=$(MINUTES) tools/soak.sh

fresh-clone: ## Clone HEAD into a temp folder and run bootstrap, check, e2e and perf there; downloads and puts the panel on screen
	tools/fresh-clone.sh

perf: ## Release build, every perf probe, rewrites docs/perf.md
	rm -rf build/perf
	$(MAKE) --no-print-directory web
	cd web && npx playwright test -c playwright.perf.config.ts
	tools/perf-panel.sh
	tools/perf-search.sh
	tools/perf-app.sh
	node tools/perf-report.mjs --require-all

phone: ## The iPhone app (M37): builds it and runs its tests on the iOS simulator, which shows no window, with ONLY=<Class> or <Class>/<test>
	ONLY="$(ONLY)" tools/phone.sh

phone-shot: ## A picture of the iPhone app on a headless simulator, NAME=<name> APPEARANCE=light|dark NOTE=<path> SETTINGS=1, into docs/evidence/shots/
	tools/phone-shot.sh "$(NAME)" "$(or $(APPEARANCE),light)" "$(NOTE)" "$(SETTINGS)"

perf-page: ## The page's own probes in headless WebKit, no screen, with ONLY=<file>.perf.ts to run one
	$(MAKE) --no-print-directory web
	cd web && npx playwright test -c playwright.perf.config.ts $(ONLY)
	node tools/perf-report.mjs

perf-panel: ## Panel open probe only
	tools/perf-panel.sh
	node tools/perf-report.mjs

perf-app: ## Cold launch, 10 MB open, idle CPU and memory probes on a Perf build, status item only, no panel
	tools/perf-app.sh

memory: ## Footprint, vmmap and heap breakdown for the memory probe into build/memory/LABEL, with LABEL=<name>
	tools/memory-breakdown.sh $(or $(LABEL),now)

perf-images: ## Footprint of a note with ten images on the Perf build, BASELINE=1 without them; puts the panel on screen, no input
	tools/perf-images.sh

perf-search: ## Search and index build probes on the 5,000-note corpus, no screen
	tools/perf-search.sh
	node tools/perf-report.mjs

corpus: ## Seeded 5,000-note corpus in a temp folder, path printed
	@node tools/corpus.mjs

run: build ## Debug build launched against a temp notes folder
	open -n build/DerivedData/Build/Products/Debug/Margin.app --args -MarginNotesRoot "$$(mktemp -d -t margin-notes)"

shot: ## Panel-only screenshot into docs/evidence/shots/, NAME=<name> APPEARANCE=light|dark MODE=edit|split|preview NOTE=<path> FIND=<query> COMMAND=<name> CARET=<text> EMPTY=1 FOLDER=<name> SEARCH=<text> WIDTH=<pt> AI=<reply> UPDATE=<version> MEANING=1 AUDIO=<path>
	APPEARANCE="$(APPEARANCE)" MODE="$(MODE)" NOTE="$(NOTE)" FIND="$(FIND)" COMMAND="$(COMMAND)" CARET="$(CARET)" EMPTY="$(EMPTY)" FOLDER="$(FOLDER)" DATABASE="$(DATABASE)" QUERY="$(QUERY)" WRITES="$(WRITES)" SEARCH="$(SEARCH)" MARKS="$(MARKS)" WITHOUTMARKS="$(WITHOUTMARKS)" WIDTH="$(WIDTH)" AI="$(AI)" UPDATE="$(UPDATE)" MEANING="$(MEANING)" AUDIO="$(AUDIO)" tools/shot.sh "$(NAME)"

flavors-doc: ## Regenerates docs/flavors.md from profiles.ts
	cd web && MARGIN_WRITE_FLAVORS_DOC=1 npx vitest run src/flavors/flavors-doc.test.ts

bases-doc: ## Regenerates docs/bases.md from syntax.ts
	cd web && MARGIN_WRITE_BASES_DOC=1 npx vitest run src/bases/bases-doc.test.ts

calc-doc: ## Regenerates docs/calc.md from the calculation fixtures
	cd web && MARGIN_WRITE_CALC_DOC=1 npx vitest run src/calc/calc-doc.test.ts

schema-doc: ## Regenerates docs/schema-abbreviations.md from the abbreviation fixtures and docs/schema-rules.md from the review rules
	cd web && MARGIN_WRITE_SCHEMA_DOC=1 npx vitest run src/schema/abbrev-doc.test.ts src/schema/review/rules-doc.test.ts

sql-live: ## Runs the SQL Margin writes for SQLite and MySQL through a real one of each, on sockets in a temp folder and no port
	rm -rf build/sql-live
	cd web && MARGIN_WRITE_SQL_LIVE=$(abspath build/sql-live) npx vitest run src/schema/translate.test.ts src/schema/review/live.test.ts
	tools/sql-live.sh

pg-keywords: ## Writes the words PostgreSQL reserves, from a throwaway server's pg_get_keywords(), into web/src/schema/reserved.json, on a socket in a temp folder and no port
	tools/pg-keywords.sh

review-live: ## Runs each review rule's check query in a throwaway PostgreSQL, on a socket in a temp folder and no port
	rm -rf build/review-live
	cd web && MARGIN_WRITE_REVIEW_LIVE=$(abspath build/review-live) npx vitest run src/schema/review/review.test.ts
	tools/review-live.sh
	cd web && MARGIN_READ_LIVE_PLANS=$(abspath build/review-live/plans) npx vitest run src/schema/review/review.test.ts

calc: ## Prints each line of FILE=<path>, or of what you type, with the answer Margin's math gives it. LOCALE=de_DE for another region. No window
	mkdir -p build
	cd web && npx rolldown src/calc/cli.ts --file ../build/calc.mjs --format esm --platform node > /dev/null
	node build/calc.mjs $(or $(LOCALE),en_US) $(FILE)

rates: ## Downloads the ECB's daily exchange rates into web/src/calc/rates.json. The one build-time fetch the owner allowed; make check never runs it
	mkdir -p build
	curl -fsS --max-time 30 https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml -o build/ecb-rates.xml
	node tools/rates.mjs build/ecb-rates.xml web/src/calc/rates.json

release: ## Release build signed with Developer ID and the hardened runtime, then tools/release-check.sh
	xcodegen generate --quiet
	$(XCODEBUILD) -configuration Release build
	tools/release-check.sh

package: release ## Packs the signed Release build into build/release/Margin-<version>.zip with its SHA-256, and checks a copy unpacked from it
	tools/package.sh

notarize: package ## Sends the packed zip to Apple's notary service with the margin-notary profile, staples the app, packs it again and checks the copy with stapler and spctl
	tools/notarize.sh

cask: ## Writes build/release/margin.rb, the Homebrew cask, for the zip make package or make notarize left, with RELEASES=<url> as its URL's base
	RELEASES=$(RELEASES) tools/cask.sh

archive: ## Builds build/release/Margin-<version>.xcarchive as a release, the one build whose title bar leaves out "(not released)", for the owner's Distribute click in Xcode
	xcodegen generate --quiet
	tools/archive.sh

install: release ## Release build to /Applications, launch, launch at login
	tools/install.sh
