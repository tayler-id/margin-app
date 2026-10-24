# Every command the loop runs. Logic longer than a line lives in tools/.

MARGIN_GIT_SHA := $(shell tools/git-sha.sh)
XCODEBUILD = xcodebuild -project Margin.xcodeproj -scheme Margin -destination 'platform=macOS' -derivedDataPath build/DerivedData MARGIN_GIT_SHA=$(MARGIN_GIT_SHA)

pending = @echo "make $@: not built yet, lands in $(1) (docs/PLAN.md)" >&2; exit 1

.PHONY: help bootstrap web build check e2e perf perf-panel corpus run shot flavors-doc install

help: ## Lists targets
	@awk -F':.*## ' '/^[a-z0-9-]+:.*## /{printf "%-12s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

bootstrap: ## npm ci --ignore-scripts in web/, Playwright WebKit install, xcodegen generate
	$(call pending,M0.3)

web: ## Vite build into App/Resources/Web/ with bundle-hash.txt
	$(call pending,M0.4)

build: ## xcodegen generate plus a Debug build
	xcodegen generate --quiet
	$(XCODEBUILD) -configuration Debug build

check: ## Tool tests and Swift unit tests now; deps, typecheck, design lint, flavors doc, Vitest and Playwright as they land
	node --test 'tools/*.test.mjs'
	xcodegen generate --quiet
	$(XCODEBUILD) -configuration Debug test -only-testing:AppTests

e2e: ## XCUITests, with ONLY=<testName> to run one
	$(call pending,M0.6)

perf: ## Release build, every perf probe, rewrites docs/perf.md
	$(call pending,M1.4)

perf-panel: ## Panel open probe only
	$(call pending,M1.5)

corpus: ## Seeded 5,000-note corpus in a temp folder, path printed
	$(call pending,M3.2)

run: ## Debug build launched against a temp notes folder
	$(call pending,M0.6)

shot: ## Panel-only screenshot into docs/evidence/shots/, NAME=<name>
	$(call pending,M0.7)

flavors-doc: ## Regenerates docs/flavors.md from profiles.ts
	$(call pending,M5.9)

install: ## Release build to /Applications, launch, launch at login
	$(call pending,M11.3)
