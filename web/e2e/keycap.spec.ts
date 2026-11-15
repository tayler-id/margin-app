import { expect, test } from "@playwright/test";
import { openEditorPage } from "./editor-page";

// SPEC "Panel anatomy", keycaps (U2): the page's .keycap matches the native KeycapView.
for (const scheme of ["light", "dark"] as const) {
  test(`a keycap is 11 px medium on a neutral fill with a hairline and a 4 px radius in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openEditorPage(page);
    const read = await page.evaluate(() => {
      const probe = (color: string) => {
        const node = document.createElement("span");
        node.style.color = color;
        document.body.append(node);
        const value = getComputedStyle(node).color;
        node.remove();
        return value;
      };
      const row = document.createElement("span");
      row.innerHTML = '<kbd class="keycap">⌘</kbd><kbd class="keycap">N</kbd>';
      document.body.append(row);
      const [first, second] = [...row.querySelectorAll<HTMLElement>(".keycap")];
      if (!first || !second) throw new Error("no keycaps");
      const style = getComputedStyle(first);
      const result = {
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        radius: style.borderTopLeftRadius,
        borderWidth: style.borderTopWidth,
        borderStyle: style.borderTopStyle,
        border: style.borderTopColor,
        hairline: probe("var(--hairline)"),
        color: style.color,
        label: probe("var(--label)"),
        background: style.backgroundColor,
        padding: style.padding,
        minWidth: style.minWidth,
        gap: second.getBoundingClientRect().left - first.getBoundingClientRect().right,
      };
      row.remove();
      return result;
    });
    expect(read.fontSize).toBe("11px");
    expect(read.fontWeight).toBe("500");
    expect(read.radius).toBe("4px");
    expect([read.borderWidth, read.borderStyle]).toEqual(["1px", "solid"]);
    expect(read.border).toBe(read.hairline);
    // The label color, so a key holds 4.5 to 1 on a chosen row (M24.36).
    expect(read.color).toBe(read.label);
    expect(read.background).toBe(scheme === "light" ? "rgba(0, 0, 0, 0.06)" : "rgba(255, 255, 255, 0.1)");
    expect(read.padding).toBe("1px 5px");
    expect(read.minWidth).toBe("18px");
    expect(read.gap).toBe(2);
  });
}
