import { decodeNativeToWeb, type ApplyResult, type BaseFilterReply, type FlushResult, type MarkdownBundle, type NativeToWeb, type RenderedDiagram, type RenderedHTML, type ResolvedKeys, type WebToNative } from "./protocol";
import type { ConvertedDocument } from "../import/convert";
import type { SchemaRenamePlan } from "../schema/rename";
import type { TaggedDocument } from "../tagged";

declare global {
  interface Window {
    /** Set by bundle-hash.js, which the build writes next to index.html. */
    __MARGIN_BUNDLE_HASH__?: string;
    margin?: { receive(json: unknown): Promise<FlushResult | ApplyResult | RenderedHTML | RenderedDiagram | ResolvedKeys | BaseFilterReply | MarkdownBundle | SchemaRenamePlan | ConvertedDocument | TaggedDocument | null> };
    webkit?: { messageHandlers: { margin: { postMessage(message: WebToNative): Promise<unknown> } } };
  }
}

export function post(message: WebToNative): Promise<unknown> {
  const handler = window.webkit?.messageHandlers.margin;
  if (!handler) throw new Error("the margin message handler is missing; the page runs only inside Margin or a test bridge");
  return handler.postMessage(message);
}

/** Installs window.margin, the one object native calls into, and tells native the page is ready. */
export function connect(handle: (message: NativeToWeb) => FlushResult | ApplyResult | ResolvedKeys | BaseFilterReply | MarkdownBundle | SchemaRenamePlan | ConvertedDocument | null | Promise<RenderedHTML> | Promise<TaggedDocument> | Promise<RenderedDiagram | null>): void {
  window.margin = { receive: async (json) => handle(decodeNativeToWeb(json)) };
  const bundleHash = window.__MARGIN_BUNDLE_HASH__;
  if (!bundleHash) throw new Error("bundle-hash.js did not set window.__MARGIN_BUNDLE_HASH__");
  void post({ type: "ready", bundleHash });
}
