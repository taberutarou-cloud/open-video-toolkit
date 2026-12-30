#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseEditTime, validateFrameRate, parseCuts, cutsFromKeptRanges, createTimeline, parseChapters, remapChapters, formatChapters, parseSrt, remapSrt, formatSrt } from "./timeline.mjs";
import {importTimelineXml, createXmlTimeline} from "./xml.mjs";
const help = `Usage: node src/cli.mjs <chapters|srt> INPUT --cuts RANGES [--duration TIME] [--fps FPS] [--ranges removed|kept]
       node src/cli.mjs <chapters|srt> INPUT --xml TIMELINE.xml
XML supports one source, a continuous normal-speed cut-only video track/project.
RANGES accepts START - END lines or CSV/TSV with start,end headers.
If --ranges kept is specified, --duration is required; --cuts contains retained intervals instead.
Frame timecodes use HH:MM:SS:FF; use HH:MM:SS;FF for 29.97/59.94 drop-frame.
Prints edited content to stdout; warnings and summary go to stderr.
Redirect stdout to a NEW file. Original inputs are never overwritten by this program.
Example: node src/cli.mjs chapters examples/chapters.txt --cuts examples/cuts.txt --duration 05:00`;
try {
  const [mode,input,...args] = process.argv.slice(2);
  if (mode === "--help" || mode === "-h") { console.log(help); process.exit(0); }
  if (!["chapters","srt"].includes(mode) || !input || args.length%2) throw new Error(help);
  const options = new Map();
  for (let i=0; i<args.length; i+=2) {
    const [flag,value]=args.slice(i,i+2);
    if (!["--cuts","--duration","--fps","--ranges","--xml"].includes(flag) || options.has(flag)) throw new Error(`Unknown or repeated option: ${flag}`);
    options.set(flag,value);
  }
  let timeline, fps;
  if(options.has("--xml")){
    if(options.size!==1)throw new Error("--xml cannot be combined with cut-list settings; FPS and duration come from XML.");
    const plan=importTimelineXml(readFileSync(options.get("--xml"),"utf8"));
    fps=plan.fps;
    timeline=createXmlTimeline(plan);
  }else{
    const cutsFile=options.get("--cuts");fps=options.get("--fps")??null;
    validateFrameRate(fps);
    const duration=options.has("--duration")?parseEditTime(options.get("--duration"),{fps}):null;
    const rangeMode=options.get("--ranges")??"removed";
    if(!["removed","kept"].includes(rangeMode))throw new Error("--ranges must be removed or kept.");
    if(!cutsFile)throw new Error("--cuts or --xml is required.");
    const ranges=parseCuts(readFileSync(cutsFile,"utf8"),{fps});
    const cuts=rangeMode==="kept"?cutsFromKeptRanges(ranges,duration):ranges;
    timeline=createTimeline(cuts,duration);
  }
  const text=readFileSync(input,"utf8");
  const result=mode==="chapters"?remapChapters(parseChapters(text,{fps}),timeline):remapSrt(parseSrt(text),timeline);
  const output=mode==="chapters"?formatChapters(result.items):formatSrt(result.items);
  process.stdout.write(output+(mode==="chapters"&&output?"\n":""));
  for(const warning of result.warnings??[]) process.stderr.write(`Chapter warning: ${warning.kind}${warning.title?": "+warning.title:""}\n`);
  process.stderr.write(`Kept ${result.items.length}; removed ${result.dropped.length}; deleted duration ${timeline.removedDuration} ms.\n`);
} catch(error) {
  console.error(error.message);
  process.exitCode=1;
}
