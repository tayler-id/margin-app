import { defineConfig } from "vitest/config";
import { wasmBase64 } from "../tools/wasm-base64.mjs";

export default defineConfig({
  plugins: [wasmBase64()],
  test: {
    include: ["src/**/*.test.ts"],
    // Vitest hands a file under node_modules to Node, which loads a .wasm as a module, so the
    // grammars go through the plugin instead (M36.6).
    server: { deps: { inline: [/tree-sitter/] } },
  },
});
