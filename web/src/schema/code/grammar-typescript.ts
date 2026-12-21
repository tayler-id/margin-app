// The bytes ride inside this chunk, since the page's connect-src 'none' refuses a fetch of a .wasm file.
import wasm from "tree-sitter-typescript/tree-sitter-typescript.wasm?base64";

export default wasm;
