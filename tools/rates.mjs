#!/usr/bin/env node
// Turns the European Central Bank's daily reference rates into web/src/calc/rates.json.
// `make rates` downloads the XML with curl; this script reads that file and opens no connection.
import { readFileSync, writeFileSync } from "node:fs";

const [xmlPath, outPath] = process.argv.slice(2);
if (xmlPath === undefined || outPath === undefined) throw new Error("usage: node tools/rates.mjs <eurofxref-daily.xml> <rates.json>");

const xml = readFileSync(xmlPath, "utf8");
const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
if (date === undefined) throw new Error(`${xmlPath} holds no <Cube time="..."> date`);
const rates = Object.fromEntries([...xml.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"](\d+(?:\.\d+)?)['"]/g)].map((match) => [match[1], match[2]]));
// The ECB publishes about 30 currencies; fewer than 20 means the file is not the daily list.
if (Object.keys(rates).length < 20 || rates.USD === undefined) throw new Error(`${xmlPath} holds ${Object.keys(rates).length} rates and no USD; expected the ECB's daily list`);

const snapshot = { source: "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml", date, base: "EUR", rates };
writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(`rates: ${Object.keys(rates).length} currencies against EUR on ${date}`);
