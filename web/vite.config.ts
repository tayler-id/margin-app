import { defineConfig, type Plugin } from "vite";
import { writeBundleHash } from "../tools/bundle-hash.mjs";
import { wasmBase64 } from "../tools/wasm-base64.mjs";

function bundleHash(): Plugin {
  let outDir = "";
  return {
    name: "margin-bundle-hash",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      writeBundleHash(outDir);
    },
  };
}

export default defineConfig({
  base: "./",
  build: {
    outDir: "../App/Resources/Web",
    emptyOutDir: true,
    // The page's font-src is 'self', so an inlined font is refused. Every asset stays a file.
    assetsInlineLimit: 0,
    rollupOptions: {
      // A plugin's frame loads the shim by a fixed name, as a classic script (M32.31).
      input: { index: "index.html", help: "help.html", "plugin-api": "src/plugins/api.ts" },
      output: { entryFileNames: (chunk) => (chunk.name === "plugin-api" ? "plugin-api.js" : "assets/[name]-[hash].js") },
    },
  },
  plugins: [wasmBase64(), bundleHash()],
});
