// The bytes ride inside this chunk, since the page's connect-src 'none' refuses a fetch of a .wasm file.
import wasm from "tree-sitter-ruby/tree-sitter-ruby.wasm?base64";

export default wasm;
