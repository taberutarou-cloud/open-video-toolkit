#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseTime, parseCuts, createTimeline, parseChapters, remapChapters, formatChapters, parseSrt, remapSrt, formatSrt } from "./timeline.mjs";
const help = `Usage: node src/cli.mjs <chapters|srt> INPUT --cuts CUTS [--duration TIME]
Prints edited content to stdout; warnings and summary go to stderr.
Redirect stdout to a NEW file. Original inputs are never overwritten by this program.
Example: node src/cli.mjs chapters examples/chapters.txt --cuts examples/cuts.txt --duration 05:00`;
try {
  const [mode,input,...args] = process.argv.slice(2);
  if (mode === "--help" || mode === "-h") { console.log(help); process.exit(0); }
  if (!["chapters","srt"].includes(mode) || !input || args.length%2) throw new Error(help);
  let cutsFile, duration = null;
  for (let i=0; i<args.length; i+=2) {
    const [flag,value]=args.slice(i,i+2);
    if (flag==="--cuts" && !cutsFile) cutsFile=value;
    else if(flag==="--duration" && duration===null) duration=parseTime(value);
    else throw new Error(`Unknown or repeated option: ${flag}`);
  }
  if (!cutsFile) throw new Error("--cuts is required.");
  const timeline=createTimeline(parseCuts(readFileSync(cutsFile,"utf8")),duration);
  const text=readFileSync(input,"utf8");
  const result=mode==="chapters"?remapChapters(parseChapters(text),timeline):remapSrt(parseSrt(text),timeline);
  const output=mode==="chapters"?formatChapters(result.items):formatSrt(result.items);
  process.stdout.write(output+(mode==="chapters"&&output?"\n":""));
  for(const warning of result.warnings??[]) process.stderr.write(`Chapter warning: ${warning.kind}${warning.title?": "+warning.title:""}\n`);
  process.stderr.write(`Kept ${result.items.length}; removed ${result.dropped.length}; deleted duration ${timeline.removedDuration} ms.\n`);
} catch(error) {
  console.error(error.message);
  process.exitCode=1;
}
