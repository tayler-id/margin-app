import { readFileSync } from "node:fs";

const suffix = ".wasm?base64";

/**
 * `import bytes from "x.wasm?base64"` gives the file as base64 text inside the chunk that imports it
 * (M36.6). The page's connect-src 'none' refuses a fetch of the file, so its bytes ride in script.
 * @returns {import("vite").Plugin}
 */
export function wasmBase64() {
  return {
    name: "margin-wasm-base64",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!source.endsWith(suffix)) return null;
      const resolved = await this.resolve(source.slice(0, -"?base64".length), importer, { skipSelf: true });
      if (!resolved) throw new Error(`margin-wasm-base64: cannot find ${source}`);
      return `${resolved.id}?base64`;
    },
    load(id) {
      if (!id.endsWith(suffix)) return null;
      return `export default ${JSON.stringify(readFileSync(id.slice(0, -"?base64".length)).toString("base64"))};`;
    },
    // web-tree-sitter names its .wasm with `new URL`, so Vite copies the file too. The page never
    // fetches it, since its bytes ride in script, so the copy leaves the bundle.
    generateBundle(_options, bundle) {
      for (const name of Object.keys(bundle)) if (name.endsWith(".wasm")) delete bundle[name];
    },
  };
}
