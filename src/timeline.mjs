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
export function parseCuts(text) {
  return lines(text).map((line, i) => {
    const parts = line.split(/\s*[-–—〜~～→]\s*/);
    if (parts.length !== 2) throw new Error(`Cut ${i+1}: use START - END.`);
    try { return parts.map(parseTime); }
    catch (err) { throw new Error(`Cut ${i+1}: ${err.message}`); }
  });
}
export function mergeCuts(cuts, duration = null) {
  if (duration !== null) {
    assertTime(duration, "duration");
    if (!duration) throw new Error("Duration must be positive.");
  }
  const sorted = cuts.map((range, i) => {
    if (!Array.isArray(range) || range.length !== 2) throw new Error(`Invalid cut ${i+1}.`);
    const [start, end] = range.map(t => assertTime(t));
    if (start >= end || (duration !== null && end > duration)) {
      throw new Error(`Cut ${i+1} has an invalid or out-of-bounds interval.`);
    }
    return [start, end];
  }).sort((a,b) => a[0]-b[0] || a[1]-b[1]);
  const merged = [];
  for (const [start,end] of sorted) {
    const last = merged.at(-1);
    if (last && last[1] >= start) last[1] = Math.max(last[1], end);
    else merged.push([start,end]);
  }
  const removed = merged.reduce((s,[start,end]) => s+end-start,0);
  if (duration !== null && removed >= duration) throw new Error("Cuts remove the entire video.");
  return merged;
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
export function parseChapters(text) {
  let previous = -1;
  return lines(text).map((line,i) => {
    const match = /^(\S+)\s+(.+)$/.exec(line);
    if (!match) throw new Error(`Chapter ${i+1}: separate time and title with a space.`);
    const time = parseTime(match[1]);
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
