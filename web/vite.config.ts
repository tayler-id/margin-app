import { defineConfig, type Plugin } from "vite";
import { writeBundleHash } from "../tools/bundle-hash.mjs";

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
  },
  plugins: [bundleHash()],
});
