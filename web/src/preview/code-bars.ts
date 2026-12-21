// M24.31: each code block's language and a Copy button, in the preview only.

/** A row above each code block in the preview: its language as its fence writes it, and a Copy button. Diagrams, math and bases draw no code element, so they get none. */
export function addCodeBars(root: ParentNode): void {
  for (const code of root.querySelectorAll<HTMLElement>("pre > code")) {
    const pre = code.parentElement;
    // An HTML block's source sits under its frame, which draws it, so it has no bar (M38.2).
    if (!pre || pre.previousElementSibling?.classList.contains("code-bar") || pre.parentElement?.classList.contains("html-block")) continue;
    const bar = document.createElement("div");
    bar.className = "code-bar";
    bar.dataset.code = (code.textContent ?? "").replace(/\n$/, "");
    const language = /(?:^|\s)language-(\S+)/.exec(code.className)?.[1];
    if (language !== undefined) {
      const label = document.createElement("span");
      label.className = "code-language";
      label.textContent = language;
      bar.append(label);
    }
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "code-copy";
    copy.textContent = "Copy";
    copy.setAttribute("aria-label", language === undefined ? "Copy the code" : `Copy the ${language} code`);
    bar.append(copy);
    pre.before(bar);
  }
}

/** A click on a Copy button copies its block's text as written and reads Copied for 1.5 seconds. */
export function routeCodeCopies(root: HTMLElement, copy: (text: string) => void): void {
  root.addEventListener(
    "click",
    (event) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>(".code-copy") : null;
      if (!button || !root.contains(button)) return;
      event.preventDefault();
      event.stopPropagation();
      copy(button.closest<HTMLElement>(".code-bar")?.dataset.code ?? "");
      button.textContent = "Copied";
      setTimeout(() => {
        button.textContent = "Copy";
      }, 1500);
    },
    true,
  );
}
