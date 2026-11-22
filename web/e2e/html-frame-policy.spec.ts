import { expect, test, type Page } from "@playwright/test";

// M38.1: what WebKit does with a frame's scripts under the editor page's policy, which M38's design
// rests on. A srcdoc frame takes the page's policy, so its inline script never runs. A frame from an
// origin of its own runs under the policy its response carries, and with no allow-same-origin its
// scripts cannot reach the page. The policy's own sandbox walls off a frame whose element has no
// sandbox attribute. A block written into that frame's shell with document.write keeps the shell's
// policy.

const pagePolicy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' margin-file: data: https:; media-src margin-file:; font-src 'self'; connect-src 'none'; frame-src margin-plugin: https://frame.test";
const framePolicy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:";

const report = `<script>
  let reach = "blocked";
  try { reach = String(parent.document.title); } catch {}
  let store = "blocked";
  try { localStorage.setItem("x", "1"); store = "open"; } catch {}
  parent.postMessage({ ran: document.body.dataset.name, reach, store }, "*");
</script>`;

const shell = `<!doctype html><script>
  addEventListener("message", (event) => {
    if (event.source !== parent) return;
    document.open();
    document.write(event.data);
    document.close();
  }, { once: true });
  parent.postMessage({ shell: "ready" }, "*");
</script>`;

async function open(page: Page): Promise<void> {
  await page.route("https://page.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/page.js") {
      await route.fulfill({
        contentType: "text/javascript",
        body: `
          window.heard = [];
          addEventListener("message", (event) => {
            window.heard.push(event.data);
            if (event.data?.shell === "ready") event.source.postMessage('<body data-name="written">' + ${JSON.stringify(report)}, "*");
          });
          const srcdoc = document.createElement("iframe");
          srcdoc.setAttribute("sandbox", "allow-scripts");
          srcdoc.srcdoc = '<body data-name="srcdoc">' + ${JSON.stringify(report)};
          const own = document.createElement("iframe");
          own.setAttribute("sandbox", "allow-scripts");
          own.src = "https://frame.test/own";
          const written = document.createElement("iframe");
          written.setAttribute("sandbox", "allow-scripts");
          written.src = "https://frame.test/shell";
          const bare = document.createElement("iframe");
          bare.src = "https://frame.test/bare";
          document.body.append(srcdoc, own, written, bare);
        `,
      });
      return;
    }
    await route.fulfill({ contentType: "text/html", headers: { "Content-Security-Policy": pagePolicy }, body: '<!doctype html><title>Note page</title><body><script src="/page.js"></script>' });
  });
  await page.route("https://frame.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path === "/shell" ? shell : `<!doctype html><body data-name="${path.slice(1)}">${report}`;
    await route.fulfill({ contentType: "text/html", headers: { "Content-Security-Policy": framePolicy }, body });
  });
  await page.goto("https://page.test/");
}

const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: unknown[] }).heard.filter((one) => typeof one === "object" && one !== null && "ran" in one));

test("a srcdoc frame runs no inline script under the page's policy, and a frame with its own policy runs it walled off from the page", async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await heard(page)).length).toBe(3);
  await page.waitForTimeout(500);
  const runs = await heard(page);
  expect(runs).toEqual(expect.arrayContaining([
    { ran: "own", reach: "blocked", store: "blocked" },
    { ran: "written", reach: "blocked", store: "blocked" },
    { ran: "bare", reach: "blocked", store: "blocked" },
  ]));
  expect(runs).toHaveLength(3);
});
