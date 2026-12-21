# Contributing to Margin

For a writing or editing bug, include the smallest Markdown example that reproduces it. Name the Markdown flavor, view mode and command you used. For a window or shortcut issue, include the macOS version and whether Margin appears in the Dock. **About Margin** shows the version and build commit.

Use invented text and remove private paths, database names and credentials. Follow the [security reporting instructions](SECURITY.md) for sensitive reports.

## Run a development build

Use a Mac running macOS 26 or later with full Xcode 26, XcodeGen, Node.js 24 and npm. Open Xcode once to finish installing its components. The development build uses ad hoc signing. You don't need a Developer ID certificate, an AI key or a database.

Clone the public source and run these commands in Terminal.

```sh
git clone https://github.com/tayler-id/margin-app.git
cd margin-app
brew install xcodegen node@24
export NODE_DIR="$(brew --prefix node@24)/bin"
make bootstrap
make build
make run
```

If you already have XcodeGen and Node 24, start with `make bootstrap`. If needed, set `NODE_DIR` to the directory containing `node` and `npm`. Bootstrap installs the locked web packages with install scripts disabled, downloads Playwright WebKit and generates the Xcode project. Xcode resolves the Swift packages on the first build.

`make run` opens a separate Debug instance with a temporary notes folder. Use sample notes there. The release and install targets require the distributor's signing identity.

## Find the relevant code

| Directory | Responsibility |
| --- | --- |
| [App](App) | Swift and AppKit windows, notes on disk, search, native commands, export and settings |
| [web/src](web/src) | CodeMirror editor, Markdown rendering, calculations, schema checks and Help |
| [bridge](bridge) | Command names and sample messages between Swift and the editor |
| [Helper](Helper) | The `margin` command and MCP server |
| [Phone](Phone) | iPhone app using the shared editor |
| [help/pages](help/pages) | Markdown for the bundled guide and public site |
| [tools](tools) | Build scripts, test data, diagnostics and packaging |

Edit `project.yml` to change the project. XcodeGen regenerates `Margin.xcodeproj` on each build. The [technical reference](docs/README.md) links to the rendering rules and example files.

## Check a change

Reproduce the problem with a small test and record the failing result. Keep the fix focused. Run the relevant target first, then `make check`.

| Command | What it checks |
| --- | --- |
| `make unit ONLY=ConnectionStoreTests` | One Swift test class |
| `make pw ONLY=help.spec.ts` | One browser test file in headless WebKit |
| `make spec` | CommonMark and GitHub Flavored Markdown examples |
| `make check` | Tool tests, dependency checks, lints, type checks, Vitest, WebKit and Swift unit tests |
| `make phone` | The iPhone app and tests on the iPhone 17 simulator with the iOS 26.4 SDK or later |
| `make help` | Lists the other targets |

The separate Mac UI tests drive the mouse and keyboard. Save your work and run them only on an idle test Mac. The database tests start temporary local servers. Live provider checks can use paid API credits.

## Submit a change

Fork the public source repository, create a branch and make one focused change. In the pull request, describe what a user can do differently and list the checks you ran. For UI changes, include a cropped screenshot with sample notes. For a change to a command or shortcut, update its Help page in the same pull request.

## Work on Help

Edit a page under [help/pages](help/pages). Keep its front matter and finish with a See also section. Link to another page with `[Tables](tables.md)`. The site turns that into `#/tables`.

```sh
make pw ONLY=help.spec.ts
make help-look NAME=install PAGE=install WIDTHS=390,1100 APPEARANCE=light,dark
make help-site
```

Open the images under `build/help-look/install/` to check the layout. Serve `build/help-site/` with a local web server to try navigation and search. The site build also copies the signed update feed from `packaging/appcast.xml`. A documentation change should leave that file untouched.
