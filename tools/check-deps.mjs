#!/usr/bin/env node
// Fails when a web dependency is not an exact pin, or when any package in the lockfile
// was published fewer than 14 days before today. Publish times live in
// web/deps-published.json so the check runs offline; --refresh rebuilds that file
// from the npm registry for every version package.json and the lockfile name.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const minimumDays = 14;
const day = 24 * 60 * 60 * 1000;
const exactPin = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function directDependencies(pkg) {
  return Object.entries({ ...pkg.dependencies, ...pkg.devDependencies });
}

function lockedPackages(lock) {
  return Object.entries(lock.packages)
    .filter(([key, entry]) => key !== "" && !entry.link)
    .map(([key, entry]) => ({
      name: entry.name ?? key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length),
      version: entry.version,
    }));
}

export function referencedVersions(pkg, lock) {
  const ids = directDependencies(pkg)
    .filter(([, spec]) => exactPin.test(spec))
    .map(([name, spec]) => `${name}@${spec}`);
  for (const { name, version } of lockedPackages(lock)) ids.push(`${name}@${version}`);
  return [...new Set(ids)];
}

export function findProblems({ pkg, lock, published, now }) {
  const problems = [];
  for (const [name, spec] of directDependencies(pkg)) {
    if (!exactPin.test(spec)) {
      problems.push(`${name}: ${spec} is not an exact version pin`);
      continue;
    }
    const locked = lock.packages[`node_modules/${name}`]?.version;
    if (locked !== spec) problems.push(`${name}: package.json pins ${spec} but package-lock.json has ${locked ?? "nothing"}`);
  }
  for (const id of referencedVersions(pkg, lock)) {
    const time = published[id];
    if (!time) {
      problems.push(`${id} has no recorded publish time; run node tools/check-deps.mjs --refresh`);
      continue;
    }
    const age = now - Date.parse(time);
    if (age < minimumDays * day) {
      problems.push(`${id} was published ${time.slice(0, 10)}, ${Math.floor(age / day)} days before today; the minimum is ${minimumDays}`);
    }
  }
  return problems;
}

/**
 * Problems with the Swift packages in project.yml: each needs `exactVersion`, a record in
 * swift-packages.json with the same version, and a publish date at least 14 days old.
 */
export function swiftPackageProblems({ yml, recorded, now }) {
  const block = /^packages:\n((?: {2}.*\n?)*)/m.exec(yml)?.[1] ?? "";
  const problems = [];
  for (const [, name, body] of block.matchAll(/^ {2}([\w.-]+):\n((?: {4}.*\n?)*)/gm)) {
    const pinned = /^ {4}exactVersion: *"?([^"\s]+)"?$/m.exec(body)?.[1];
    const record = recorded[name];
    if (!pinned) problems.push(`${name}: project.yml pins no exactVersion`);
    else if (!record) problems.push(`${name}: swift-packages.json has no record of it`);
    else if (record.version !== pinned) problems.push(`${name}: project.yml pins ${pinned} but swift-packages.json records ${record.version}`);
    else {
      const age = now - Date.parse(record.published);
      if (!(age >= minimumDays * day)) {
        problems.push(`${name}@${pinned} was published ${record.published.slice(0, 10)}, ${Math.floor(age / day)} days before today; the minimum is ${minimumDays}`);
      }
    }
  }
  return problems;
}

async function fetchPublished(ids) {
  const byName = new Map();
  for (const id of ids) {
    const at = id.lastIndexOf("@");
    const name = id.slice(0, at);
    byName.set(name, [...(byName.get(name) ?? []), id.slice(at + 1)]);
  }
  const published = {};
  const queue = [...byName.entries()];
  async function worker() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [name, versions] = next;
      const response = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
      if (!response.ok) throw new Error(`registry returned ${response.status} for ${name}`);
      const { time } = await response.json();
      for (const version of versions) {
        if (!time?.[version]) throw new Error(`registry has no publish time for ${name}@${version}`);
        published[`${name}@${version}`] = time[version];
      }
    }
  }
  await Promise.all(Array.from({ length: 16 }, worker));
  return Object.fromEntries(Object.entries(published).sort(([a], [b]) => a.localeCompare(b)));
}

async function main() {
  const web = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
  const pkg = JSON.parse(readFileSync(join(web, "package.json"), "utf8"));
  const lock = JSON.parse(readFileSync(join(web, "package-lock.json"), "utf8"));
  const publishedPath = join(web, "deps-published.json");
  let published;
  if (process.argv.includes("--refresh")) {
    published = await fetchPublished(referencedVersions(pkg, lock));
    writeFileSync(publishedPath, `${JSON.stringify(published, null, 2)}\n`);
  } else {
    published = JSON.parse(readFileSync(publishedPath, "utf8"));
  }
  const root = join(web, "..");
  const yml = readFileSync(join(root, "project.yml"), "utf8");
  const recorded = JSON.parse(readFileSync(join(root, "swift-packages.json"), "utf8"));
  const problems = [...findProblems({ pkg, lock, published, now: Date.now() }), ...swiftPackageProblems({ yml, recorded, now: Date.now() })];
  for (const problem of problems) console.error(`check-deps: ${problem}`);
  if (problems.length > 0) process.exit(1);
  const swift = Object.keys(recorded).length;
  console.log(`check-deps: ${referencedVersions(pkg, lock).length} packages and ${swift} Swift package${swift === 1 ? "" : "s"}, all exact pins and at least ${minimumDays} days old`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
