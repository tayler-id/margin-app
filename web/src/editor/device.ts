// M37.4: what the device under the page can do. Running code and queries stay on the Mac (D55), so
// the phone says it runs neither and the page draws no Run and starts no run.

let runs = true;

export function setRunsCode(value: boolean): void {
  runs = value;
}

/** Whether this device runs a code block or a SQL block, true on the Mac. */
export function runsCode(): boolean {
  return runs;
}
