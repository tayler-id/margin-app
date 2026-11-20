/** The notes open in tabs, in their order, and which tab is current (M24.17). */
export interface Tabs {
  readonly ids: readonly string[];
  readonly current: number;
}

/** A change to the tabs, and the note native must open for it, when it is not the one on screen. */
export interface Step {
  readonly tabs: Tabs;
  readonly open?: string;
}

export const noTabs: Tabs = { ids: [], current: 0 };

/** A note the editor opened, however it was asked for: it goes in the current tab, unless another tab holds it already. */
export function opened(tabs: Tabs, id: string): Tabs {
  if (tabs.ids.length === 0) return { ids: [id], current: 0 };
  if (tabs.ids[tabs.current] === id) return tabs;
  const held = tabs.ids.indexOf(id);
  if (held >= 0) return { ids: tabs.ids, current: held };
  return { ids: tabs.ids.map((each, index) => (index === tabs.current ? id : each)), current: tabs.current };
}

/** A second tab on the current note, right after it. The next note opened fills it, which for New Tab is the blank note native makes. */
export function newTab(tabs: Tabs): Tabs {
  const id = tabs.ids[tabs.current];
  if (id === undefined) return tabs;
  return { ids: [...tabs.ids.slice(0, tabs.current + 1), id, ...tabs.ids.slice(tabs.current + 1)], current: tabs.current + 1 };
}

/** Makes `index` current, with its note opened when the screen shows another. */
function choose(tabs: Tabs, index: number): Step {
  const id = tabs.ids[index];
  if (id === undefined) return { tabs };
  const next = { ids: tabs.ids, current: index };
  return id === tabs.ids[tabs.current] ? { tabs: next } : { tabs: next, open: id };
}

/** Closes tab `index`. The current tab's place goes to the tab before it, or after it when it was first, and the last tab stays. */
export function closed(tabs: Tabs, index: number): Step {
  if (tabs.ids.length < 2) return { tabs };
  const ids = tabs.ids.filter((_, at) => at !== index);
  if (index !== tabs.current) return { tabs: { ids, current: index < tabs.current ? tabs.current - 1 : tabs.current } };
  const current = Math.max(index - 1, 0);
  const id = ids[current];
  return id === undefined || id === tabs.ids[index] ? { tabs: { ids, current } } : { tabs: { ids, current }, open: id };
}

/** A saved layout's tabs (M24.60), with the current tab's note opened when the screen shows another. A layout with none leaves the row as it is. */
export function restored(tabs: Tabs, next: Tabs): Step {
  const id = next.ids[next.current];
  if (id === undefined) return { tabs };
  return id === tabs.ids[tabs.current] ? { tabs: next } : { tabs: next, open: id };
}

export function chosen(tabs: Tabs, index: number): Step {
  return choose(tabs, index);
}

/** The next or the previous tab, round the row. */
export function stepped(tabs: Tabs, by: 1 | -1): Step {
  const count = tabs.ids.length;
  return choose(tabs, (tabs.current + by + count) % count);
}

export function moved(tabs: Tabs, from: string, to: string): Tabs {
  return tabs.ids.includes(from) ? { ids: tabs.ids.map((id) => (id === from ? to : id)), current: tabs.current } : tabs;
}

/** Closes each tab whose note is not in `alive`. The note on screen is native's to replace, so its tab stays. */
export function kept(tabs: Tabs, alive: ReadonlySet<string>): Tabs {
  const stays = (id: string, index: number) => index === tabs.current || alive.has(id);
  const current = tabs.ids.slice(0, tabs.current).filter(stays).length;
  return { ids: tabs.ids.filter(stays), current };
}

/** What the row asks of the page: native to open a note, a note's title, and native to make New Tab's blank note. */
export interface TabHost {
  open(id: string): void;
  title(id: string): string;
  blank(): void;
}

/**
 * The row of tabs above the editor, for VoiceOver a tab list named Tabs. It shows while two
 * notes or more are open in tabs. A click on a tab, or on its close button, leaves the keys
 * in the editor.
 */
export class TabRow {
  readonly dom = document.createElement("div");
  private tabs: Tabs = noTabs;

  constructor(private readonly host: TabHost) {
    this.dom.className = "tabs";
    this.dom.setAttribute("role", "tablist");
    this.dom.setAttribute("aria-label", "Tabs");
    this.dom.hidden = true;
    this.dom.addEventListener("mousedown", (event) => event.preventDefault());
  }

  opened(id: string): void {
    this.set({ tabs: opened(this.tabs, id) });
  }

  moved(from: string, to: string): void {
    this.set({ tabs: moved(this.tabs, from, to) });
  }

  kept(alive: ReadonlySet<string>): void {
    this.set({ tabs: kept(this.tabs, alive) });
  }

  newTab(): void {
    this.set({ tabs: newTab(this.tabs) });
    this.host.blank();
  }

  /** The tabs as a saved layout keeps them. */
  get state(): Tabs {
    return this.tabs;
  }

  restore(tabs: Tabs): void {
    this.set(restored(this.tabs, tabs));
  }

  close(index = this.tabs.current): void {
    this.set(closed(this.tabs, index));
  }

  step(by: 1 | -1): void {
    this.set(stepped(this.tabs, by));
  }

  private set({ tabs, open }: Step): void {
    this.tabs = tabs;
    this.render();
    if (open !== undefined) this.host.open(open);
  }

  private render(): void {
    const { ids, current } = this.tabs;
    this.dom.hidden = ids.length < 2;
    this.dom.replaceChildren(
      ...ids.map((id, index) => {
        const title = this.host.title(id);
        const tab = document.createElement("div");
        tab.className = "tab";
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(index === current));
        tab.setAttribute("aria-label", title);
        tab.title = title;
        const words = document.createElement("span");
        words.className = "tab-title";
        words.textContent = title;
        const close = document.createElement("button");
        close.type = "button";
        close.className = "tab-close";
        close.textContent = "×";
        close.setAttribute("aria-label", `Close ${title}`);
        close.addEventListener("click", (event) => {
          event.stopPropagation();
          this.close(index);
        });
        tab.addEventListener("click", () => this.set(chosen(this.tabs, index)));
        tab.append(words, close);
        return tab;
      }),
    );
  }
}

let row: TabRow | undefined;

/** Gives the tab commands their row. */
export function connectTabs(tabs: TabRow): void {
  row = tabs;
}

/** New Tab, Close Tab, Next Tab and Previous Tab, as the editor's commands run them. */
export const tabCommands = {
  newTab: (): boolean => (row?.newTab(), true),
  closeTab: (): boolean => (row?.close(), true),
  nextTab: (): boolean => (row?.step(1), true),
  previousTab: (): boolean => (row?.step(-1), true),
};
