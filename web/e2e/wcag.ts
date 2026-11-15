import type { Page } from "@playwright/test";

// WCAG 2.2's arithmetic for the contrast specs (M17.4, M24.36): a color laid over the fills behind
// it, its relative luminance, and the ratio of two colors.

/** The editor's solid surface, which native draws behind the page: NSColor.textBackgroundColor in each appearance. */
export const surfaces = { light: [255, 255, 255], dark: [30, 30, 30] } as const;

export type Scheme = keyof typeof surfaces;

export function parse(color: string): [number, number, number, number] {
  const parts = color.match(/[\d.]+/g)?.map(Number);
  if (!color.startsWith("rgb") || parts === undefined || parts.length < 3) throw new Error(`not an rgb color: ${color}`);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
}

/** `color` laid over `under`, with its own alpha times `opacity`. */
export const over = (color: string, under: readonly number[], opacity = 1): number[] => {
  const [r, g, b, alpha] = parse(color);
  const a = alpha * opacity;
  return [r, g, b].map((channel, i) => channel * a + (under[i] ?? 0) * (1 - a));
};

export function luminance(rgb: readonly number[]): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** The contrast ratio of two colors, to two places. WCAG does not round, so a test compares against the threshold with this value's places in mind. */
export function ratio(a: readonly number[], b: readonly number[]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round((((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05)) * 100) / 100;
}

/** One visible run of text: its color, the fills behind it from the outermost, the opacity it is drawn at, and its size and weight. */
export interface TextRun {
  readonly label: string;
  readonly color: string;
  readonly behind: readonly string[];
  readonly opacity: number;
  readonly size: number;
  readonly weight: number;
}

/**
 * Every run of text the viewport shows, with a field's placeholder while the field is empty. A
 * disabled control and anything marked aria-hidden are passed over, as 1.4.3 passes over inactive
 * controls and pure decoration.
 */
export const textRuns = (page: Page): Promise<TextRun[]> =>
  page.evaluate(() => {
    const runs: TextRun[] = [];
    const shown = (element: Element): boolean => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      if (style.visibility !== "visible" || box.width === 0 || box.height === 0 || box.bottom <= 0 || box.right <= 0 || box.top >= innerHeight || box.left >= innerWidth) return false;
      // Text under an overlay, such as the slides or the palette, is not on show.
      const rect = element.getClientRects()[0] ?? box;
      const hit = document.elementFromPoint(Math.min(Math.max(rect.left + rect.width / 2, 0), innerWidth - 1), Math.min(Math.max(rect.top + rect.height / 2, 0), innerHeight - 1));
      return hit === null || hit === element || element.contains(hit) || hit.contains(element);
    };
    const quiet = (element: Element) => element.closest("[disabled], [aria-disabled='true'], [aria-hidden='true']") !== null;
    const run = (element: Element, color: string, words: string): TextRun => {
      let opacity = 1;
      const behind: string[] = [];
      for (let node: Element | null = element; node !== null; node = node.parentElement) {
        const style = getComputedStyle(node);
        opacity *= Number(style.opacity);
        behind.unshift(style.backgroundColor);
      }
      const style = getComputedStyle(element);
      const name = `${element.tagName.toLowerCase()}${[...element.classList].map((name) => `.${name}`).join("")}`;
      return { label: `${name} "${words.slice(0, 32)}"`, color, behind, opacity, size: parseFloat(style.fontSize), weight: Number(style.fontWeight) };
    };
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const words = node.textContent?.trim() ?? "";
      const element = node.parentElement;
      if (words === "" || element === null || seen.has(element)) continue;
      seen.add(element);
      if (!shown(element) || quiet(element)) continue;
      const drawn = run(element, getComputedStyle(element).color, words);
      if (drawn.opacity > 0) runs.push(drawn);
    }
    for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[placeholder], textarea[placeholder]")) {
      if (field.value !== "" || !shown(field) || quiet(field)) continue;
      runs.push(run(field, getComputedStyle(field, "::placeholder").color, `placeholder ${field.placeholder}`));
    }
    return runs;
  });

/** What 1.4.3 asks of a run: 3:1 for text of 24 pixels, or 18.66 pixels bold, and 4.5:1 for the rest. */
export const needs = (run: TextRun): number => (run.size >= 24 || (run.size >= 18.66 && run.weight >= 700) ? 3 : 4.5);

/** Each run whose ratio against what is behind it falls short of what 1.4.3 asks, with that ratio. */
export function shortRuns(runs: readonly TextRun[], scheme: Scheme): string[] {
  return runs.flatMap((run) => {
    const backdrop = run.behind.reduce<readonly number[]>((under, fill) => over(fill, under), surfaces[scheme]);
    const found = ratio(over(run.color, backdrop, run.opacity), backdrop);
    return found < needs(run) ? [`${run.label} ${found} ${run.color}`] : [];
  });
}

/** A target the pointer can take, where it sits, and whether it sits in a line of text, which 2.5.8 passes over. */
export interface Target {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly inline: boolean;
}

export const targets = (page: Page): Promise<Target[]> =>
  page.evaluate(() => {
    const found: Target[] = [];
    for (const element of document.querySelectorAll("button, [role=button], [role=option], [role=tab], [role=menuitem], [role=checkbox], input[type=checkbox], select, summary")) {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      if (style.visibility !== "visible" || Number(style.opacity) === 0 || box.width === 0 || box.height === 0) continue;
      if (box.bottom <= 0 || box.right <= 0 || box.top >= innerHeight || box.left >= innerWidth) continue;
      const hit = document.elementFromPoint(Math.min(Math.max(box.x + box.width / 2, 0), innerWidth - 1), Math.min(Math.max(box.y + box.height / 2, 0), innerHeight - 1));
      if (hit !== null && hit !== element && !element.contains(hit) && !hit.contains(element)) continue;
      if (element.closest("[disabled], [aria-hidden='true']")) continue;
      const name = `${element.tagName.toLowerCase()}${[...element.classList].map((name) => `.${name}`).join("")}`;
      const words = (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 24);
      found.push({ label: `${name} "${words}"`, x: box.x, y: box.y, width: box.width, height: box.height, inline: element.closest(".cm-line, p, li, td, th") !== null });
    }
    return found;
  });

/**
 * Each target under 24 by 24 pixels that 2.5.8's spacing exception does not save: a 24-pixel circle
 * on its centre meets another target, or another small target's circle.
 */
export function smallTargets(found: readonly Target[]): string[] {
  const small = (target: Target) => target.width < 24 || target.height < 24;
  const centre = (target: Target) => [target.x + target.width / 2, target.y + target.height / 2] as const;
  return found.flatMap((target) => {
    if (target.inline || !small(target)) return [];
    const [cx, cy] = centre(target);
    const crowded = found.some((other) => {
      if (other === target) return false;
      if (small(other) && !other.inline) {
        const [ox, oy] = centre(other);
        return Math.hypot(cx - ox, cy - oy) < 24;
      }
      const nearestX = Math.max(other.x, Math.min(cx, other.x + other.width));
      const nearestY = Math.max(other.y, Math.min(cy, other.y + other.height));
      return Math.hypot(cx - nearestX, cy - nearestY) < 12;
    });
    return crowded ? [`${target.label} ${Math.round(target.width)}x${Math.round(target.height)}`] : [];
  });
}
