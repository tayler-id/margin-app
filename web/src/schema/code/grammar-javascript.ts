// The bytes ride inside this chunk, since the page's connect-src 'none' refuses a fetch of a .wasm file.
import wasm from "tree-sitter-javascript/tree-sitter-javascript.wasm?base64";

export default wasm;
