// Pure timeline math. All times are integer milliseconds; intervals are [start, end).
const MAX_MS = 99999 * 3600000 + 3599999;
function assertTime(value, name = "time") {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_MS) {
    throw new Error(`Invalid ${name}: ${value}`);
  }
  return value;
}
export function parseTime(input) {
  const match = /^(\d{1,5}):([0-5]\d)(?::([0-5]\d))?(?:[.,](\d{1,3}))?$/.exec(String(input).trim());
  if (!match) throw new Error(`Invalid time: ${input}. Use MM:SS or HH:MM:SS[.mmm].`);
  const [, first, second, third, fraction = ""] = match;
  const seconds = third === undefined
    ? Number(first) * 60 + Number(second)
    : Number(first) * 3600 + Number(second) * 60 + Number(third);
  return assertTime(seconds * 1000 + Number(fraction.padEnd(3, "0")));
}
// Frame-coded times are measured from 00:00:00:00, not an arbitrary source timecode origin.
const FRAME_RATES = Object.freeze({
  "23.976":[24000,1001,24], "24000/1001":[24000,1001,24],
  "24":[24,1,24], "25":[25,1,25],
  "29.97":[30000,1001,30], "30000/1001":[30000,1001,30],
  "30":[30,1,30], "50":[50,1,50],
  "59.94":[60000,1001,60], "60000/1001":[60000,1001,60],
  "60":[60,1,60]
});
export function validateFrameRate(fps) {
  if (fps === null || fps === undefined || fps === "") return null;
  const key = String(fps);
  if (!Object.hasOwn(FRAME_RATES, key)) throw new Error("Unsupported frame rate. Use 23.976, 24, 25, 29.97, 30, 50, 59.94 or 60 fps.");
  return [...FRAME_RATES[key]];
}
export function parseEditTime(input, { fps = null } = {}) {
  const rate = validateFrameRate(fps);
  const match = /^(\d{1,5}):([0-5]\d):([0-5]\d)([:;])(\d{2})$/.exec(String(input).trim());
  if (!match) return parseTime(input);
  if (!rate) throw new Error("Select the original video's frame rate to use HH:MM:SS:FF or HH:MM:SS;FF.");
  const [num, den, nominal] = rate;
  const [,hh,mm,ss,separator,ff] = match;
  const hours = Number(hh), minutes = Number(mm), seconds = Number(ss), frame = Number(ff);
  if (frame >= nominal) throw new Error("Frame number exceeds the selected frame rate: " + input);
  const totalMinutes = hours * 60 + minutes;
  let frameCount = (totalMinutes * 60 + seconds) * nominal + frame;
  if (separator === ";") {
    if (den !== 1001 || (nominal !== 30 && nominal !== 60)) {
      throw new Error("Drop-frame timecode requires 29.97 or 59.94 fps.");
    }
    const droppedPerMinute = nominal === 30 ? 2 : 4;
    if (minutes % 10 !== 0 && seconds === 0 && frame < droppedPerMinute) {
      throw new Error("This frame label is skipped in drop-frame timecode: " + input);
    }
    frameCount -= droppedPerMinute * (totalMinutes - Math.floor(totalMinutes / 10));
  }
  // Round once at each entered boundary; use integers to avoid timecode drift.
  const scaled = BigInt(frameCount) * 1000n * BigInt(den);
  return assertTime(Number((scaled + BigInt(Math.floor(num/2))) / BigInt(num)));
}
const pad = (n, len = 2) => String(n).padStart(len, "0");
export function formatTime(ms, { precision = false, srt = false } = {}) {
  assertTime(ms);
  const whole = Math.floor(ms / 1000);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const seconds = whole % 60;
  const time = (hours || srt ? pad(hours) + ":" : "") + pad(minutes) + ":" + pad(seconds);
  return time + (precision || srt ? (srt ? "," : ".") + pad(ms % 1000, 3) : "");
}
function lines(text) {
  return String(text).replace(/^\uFEFF/, "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}
// A header identifies CSV/TSV unambiguously even when plain timestamps contain commas.
function parseDelimitedRow(row, delimiter) {
  const cells = [];
  let value = "", quoted = false, closed = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (quoted) {
      if (c === '"' && row[i+1] === '"') { value += '"'; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else value += c;
    } else if (c === delimiter) {
      cells.push(value.trim()); value = ""; closed = false;
    } else if (c === '"' && !value.trim() && !closed) {
      value = ""; quoted = true;
    } else if (closed) {
      if (!/\s/.test(c)) throw new Error("Unexpected text after a quoted field.");
    } else if (c === '"') {
      throw new Error("Unexpected quote in a delimited field.");
    } else value += c;
  }
  if (quoted) throw new Error("Unclosed quoted field.");
  cells.push(value.trim());
  return cells;
}
export function parseCuts(text, { fps = null } = {}) {
  validateFrameRate(fps);
  const rows = String(text).replace(/^\uFEFF/,"").split(/\r?\n/).filter(row=>row.trim());
  if (!rows.length) return [];
  const delimiter = rows[0].includes("\t") ? "\t" : ",";
  const header = parseDelimitedRow(rows[0], delimiter).map(c => c.toLowerCase());
  const startNames = ["start","開始"], endNames = ["end","終了"];
  const startCols = header.map((c,i) => startNames.includes(c)?i:-1).filter(i=>i>=0);
  const endCols = header.map((c,i) => endNames.includes(c)?i:-1).filter(i=>i>=0);
  if (startCols.length || endCols.length) {
    if (startCols.length !== 1 || endCols.length !== 1) {
      throw new Error("CSV/TSV must have exactly one start and one end column (or 開始 and 終了).");
    }
    return rows.slice(1).map((row,i) => {
      try {
        const cells = parseDelimitedRow(row,delimiter);
        if (cells.length !== header.length) throw new Error("Column count does not match the header.");
        return [cells[startCols[0]],cells[endCols[0]]].map(t=>parseEditTime(t,{fps}));
      } catch (error) { throw new Error("CSV/TSV row " + (i+2) + ": " + error.message); }
    });
  }
  return rows.map((line, i) => {
    const parts = line.split(/\s*[-–—〜~～→]\s*/);
    if (parts.length !== 2) throw new Error("Range " + (i+1) + ": use START - END or a start,end CSV/TSV header.");
    try { return parts.map(t=>parseEditTime(t,{fps})); }
    catch (err) { throw new Error("Range " + (i+1) + ": " + err.message); }
  });
}
function mergeRanges(ranges, duration = null) {
  if (duration !== null) {
    assertTime(duration, "duration");
    if (!duration) throw new Error("Duration must be positive.");
  }
  const sorted = ranges.map((range, i) => {
    if (!Array.isArray(range) || range.length !== 2) throw new Error("Invalid range " + (i+1) + ".");
    const [start, end] = range.map(t => assertTime(t));
    if (start >= end || (duration !== null && end > duration)) {
      throw new Error("Range " + (i+1) + " has an invalid or out-of-bounds interval.");
    }
    return [start, end];
  }).sort((a,b) => a[0]-b[0] || a[1]-b[1]);
  const merged = [];
  for (const [start,end] of sorted) {
    const last = merged.at(-1);
    if (last && last[1] >= start) last[1] = Math.max(last[1], end);
    else merged.push([start,end]);
  }
  return merged;
}
export function mergeCuts(cuts, duration = null) {
  const merged = mergeRanges(cuts,duration);
  const removed = merged.reduce((s,[start,end]) => s+end-start,0);
  if (duration !== null && removed >= duration) throw new Error("Cuts remove the entire video.");
  return merged;
}
export function cutsFromKeptRanges(kept, duration) {
  if (duration === null || duration === undefined) throw new Error("Original duration is required when entering retained ranges.");
  if (!kept.length) throw new Error("Enter at least one retained range.");
  const merged = mergeRanges(kept,duration);
  let cursor = 0;
  const cuts = [];
  for (const [a,b] of merged) {
    if (cursor < a) cuts.push([cursor,a]);
    cursor = b;
  }
  if (cursor < duration) cuts.push([cursor,duration]);
  return cuts;
}
export function createTimeline(cuts, duration = null) {
  const merged = mergeCuts(cuts, duration);
  const starts = merged.map(range => range[0]);
  const ends = merged.map(range => range[1]);
  const prefix = [0];
  for (const [a,b] of merged) prefix.push(prefix.at(-1) + b-a);
  function locate(t) {
    assertTime(t);
    if (duration !== null && t > duration) throw new Error("Time is past the original duration.");
    let low = 0, high = ends.length;
    while (low < high) {
      const mid = Math.floor((low+high)/2);
      if (ends[mid] <= t) low = mid+1; else high = mid;
    }
    return low;
  }
  function map(t) {
    const i = locate(t);
    const extra = i < starts.length ? Math.max(0,t-starts[i]) : 0;
    return t-prefix[i]-extra;
  }
  function isRemoved(t) {
    const i = locate(t);
    return i < starts.length && starts[i] <= t;
  }
  return Object.freeze({
    cuts: Object.freeze(merged.map(range => Object.freeze(range))),
    originalDuration: duration,
    removedDuration: prefix.at(-1),
    editedDuration: duration === null ? null : duration-prefix.at(-1),
    map, isRemoved
  });
}
export function parseChapters(text, { fps = null } = {}) {
  let previous = -1;
  return lines(text).map((line,i) => {
    const match = /^(\S+)\s+(.+)$/.exec(line);
    if (!match) throw new Error(`Chapter ${i+1}: separate time and title with a space.`);
    const time = parseEditTime(match[1],{fps});
    if (time <= previous) throw new Error(`Chapter ${i+1}: times must be strictly increasing.`);
    previous = time;
    return { time, title: match[2] };
  });
}
export function remapChapters(chapters, timeline) {
  const kept = [], dropped = [], warnings = [];
  let previous = -1;
  for (const item of chapters) {
    const time = assertTime(item.time);
    if (time <= previous) throw new Error("Chapter times must be strictly increasing.");
    previous = time;
    if (timeline.originalDuration !== null && time >= timeline.originalDuration) throw new Error("Chapter is outside the video.");
    if (timeline.isRemoved(time)) dropped.push(item);
    else kept.push({ ...item, time: timeline.map(time) });
  }
  // YouTube chapter timestamps are emitted in whole seconds.
  const seconds = kept.map(item => Math.floor(item.time/1000));
  if (kept.length < 3) warnings.push({kind:"few"});
  if (seconds[0] !== 0) warnings.push({kind:"start"});
  for (let i=0; i<seconds.length; i++) {
    const next = seconds[i+1] ?? (timeline.editedDuration === null ? null : Math.floor(timeline.editedDuration/1000));
    if (next !== null && next-seconds[i]<10) warnings.push({kind:"short",time:kept[i].time,title:kept[i].title});
    if(i && seconds[i]===seconds[i-1]) warnings.push({kind:"duplicate",time:kept[i].time,title:kept[i].title});
  }
  return {items: kept, dropped, warnings};
}
export function formatChapters(items) {
  return items.map(item => `${formatTime(item.time)} ${item.title}`).join("\n");
}
const SRT_TIME = "\\d{2,5}:[0-5]\\d:[0-5]\\d,\\d{3}";
const SRT_LINE = new RegExp(`^(${SRT_TIME})[ \\t]+-->[ \\t]+(${SRT_TIME})$`);
export function parseSrt(text) {
  const cleaned = String(text).replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").trim();
  if (!cleaned) return [];
  return cleaned.split(/\n[ \t]*\n+/).map((block,i) => {
    const rows = block.split("\n");
    if (!/^\d+$/.test(rows[0]?.trim())) throw new Error(`SRT cue ${i+1}: expected numeric index.`);
    const match = SRT_LINE.exec(rows[1]?.trim() ?? "");
    if (!match || rows.length < 3 || rows.slice(2).every(row => !row.trim())) {
      throw new Error(`SRT cue ${i+1}: expected a standard timestamp line and text.`);
    }
    const start = parseTime(match[1]), end = parseTime(match[2]);
    if (start >= end) throw new Error(`SRT cue ${i+1}: end must follow start.`);
    return { start, end, text: rows.slice(2).join("\n") };
  });
}
export function remapSrt(cues, timeline) {
  const items = [], dropped = [];
  for (const cue of cues) {
    const start = assertTime(cue.start), end = assertTime(cue.end);
    if (end <= start) throw new Error("Subtitle end must follow start.");
    if(timeline.originalDuration !== null && end > timeline.originalDuration) throw new Error("Subtitle ends after the original video.");
    const newStart = timeline.map(start), newEnd = timeline.map(end);
    if (newStart===newEnd) dropped.push(cue);
    else items.push({...cue,start:newStart,end:newEnd});
  }
  return {items, dropped};
}
export function formatSrt(cues) {
  return cues.map((cue,i) => `${i+1}\n${formatTime(cue.start,{srt:true})} --> ${formatTime(cue.end,{srt:true})}\n${cue.text}`).join("\n\n") + (cues.length ? "\n" : "");
}
