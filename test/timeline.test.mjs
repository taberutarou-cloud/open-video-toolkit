import {test} from "node:test";
import assert from "node:assert/strict";
import {parseTime,parseEditTime,validateFrameRate,formatTime,parseCuts,mergeCuts,cutsFromKeptRanges,createTimeline,parseChapters,remapChapters,formatChapters,parseSrt,remapSrt,formatSrt} from "../src/timeline.mjs";
test("time notation and milliseconds",()=>{
  assert.equal(parseTime("1:23"),83_000);
  assert.equal(parseTime("01:02:03.04"),3_723_040);
  assert.equal(parseTime("02:03,9"),123_900);
  assert.equal(formatTime(3_723_040,{precision:true}),"01:02:03.040");
  assert.equal(formatTime(123_900,{srt:true}),"00:02:03,900");
  assert.equal(parseTime("125:00"),7_500_000);
  for(const bad of ["1:60","1:2","-1:00","1:00.1234","1:60:00"]) assert.throws(()=>parseTime(bad));
});
test("cut parsing, overlap, adjacency and sorting",()=>{
  const cuts=parseCuts("\uFEFF00:15 – 00:25\r\n00:10 - 00:20\n00:25 → 00:30");
  assert.deepEqual(mergeCuts(cuts), [[10_000,30_000]]);
  assert.throws(()=>mergeCuts([[100,50]]));
  assert.throws(()=>mergeCuts([[0,100]],100));
  assert.throws(()=>mergeCuts([[20,101]],100));
});
test("half-open boundary and mapping after multiple cuts",()=>{
  const t=createTimeline([[1_000,2_000],[3_000,3_500]],5_000);
  assert.equal(t.removedDuration,1500);
  assert.equal(t.editedDuration,3500);
  assert.equal(t.isRemoved(1000),true);
  assert.equal(t.isRemoved(1999),true);
  assert.equal(t.isRemoved(2000),false);
  assert.equal(t.map(1999),1000);
  assert.equal(t.map(2000),1000);
  assert.equal(t.map(4000),2500);
  assert.throws(()=>t.map(5001));
});
test("mapping agrees with brute force over deterministic random cuts",()=>{
  let s=42;
  const random=n=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s%n};
  for(let run=0;run<40;run++){
    const cuts=Array.from({length:8},()=>{const a=random(98),b=a+1+random(100-a);return[a,b]});
    const timeline=createTimeline(cuts);
    let expected=0;
    for(let i=0;i<=100;i++){
      assert.equal(timeline.map(i),expected);
      const removed=cuts.some(([a,b])=>i>=a&&i<b);
      assert.equal(timeline.isRemoved(i),removed);
      if(!removed) expected++;
    }
  }
});
test("chapters inside cuts are removed, end boundary retained",()=>{
  const t=createTimeline([[10_000,20_000],[30_000,40_000]],60_000);
  const r=remapChapters(parseChapters("00:00 Intro\n00:10 Removed\n00:20 Next\n00:45 Finish"),t);
  assert.equal(formatChapters(r.items),"00:00 Intro\n00:10 Next\n00:25 Finish");
  assert.equal(r.dropped[0].title,"Removed");
  assert.deepEqual(r.warnings,[]);
});
test("chapter warnings and input errors",()=>{
  const t=createTimeline([],20_000);
  const r=remapChapters(parseChapters("00:01 A\n00:01.800 B"),t);
  assert.ok(r.warnings.some(x=>x.kind==="few"));
  assert.ok(r.warnings.some(x=>x.kind==="start"));
  assert.ok(r.warnings.some(x=>x.kind==="duplicate"));
  assert.throws(()=>parseChapters("00:10 A\n00:09 B"));
  assert.throws(()=>remapChapters(parseChapters("00:20 End"),t));
});
test("SRT clips partial cues and removes completely cut cues",()=>{
  const input="\uFEFF1\r\n00:00:05,000 --> 00:00:15,000\r\nHello\r\nWorld\r\n\r\n2\r\n00:00:12,000 --> 00:00:18,000\r\nDrop\r\n\r\n3\r\n00:00:18,000 --> 00:00:23,500\r\nEnd";
  const r=remapSrt(parseSrt(input),createTimeline([[10000,20000]],30000));
  assert.equal(r.dropped.length,1);
  assert.equal(formatSrt(r.items),"1\n00:00:05,000 --> 00:00:10,000\nHello\nWorld\n\n2\n00:00:10,000 --> 00:00:13,500\nEnd\n");
});
test("SRT cue spanning several cuts compresses to a continuous cue",()=>{
  const r=remapSrt([{start:1000,end:9000,text:"Line"}],createTimeline([[2000,3000],[4000,6000]],10000));
  assert.deepEqual(r.items,[{start:1000,end:6000,text:"Line"}]);
});
test("SRT validation and empty result",()=>{
  assert.throws(()=>parseSrt("1\n00:00:01,000 --> 00:00:00,000\nOops"));
  assert.throws(()=>parseSrt("1\n00:00:00,000 --> 00:00:01,000"));
  assert.throws(()=>parseSrt("1\n00:00:00,000 --> 00:00:01,000 X1:0\nText"));
  assert.throws(()=>remapSrt([{start:0,end:1001,text:"x"}],createTimeline([],1000)));
  assert.equal(formatSrt(remapSrt([{start:0,end:1000,text:"x"}],createTimeline([[0,1000]])).items),"");
});

test("integer and rational frame timecode conversions",()=>{
  assert.equal(parseEditTime("00:00:00:01",{fps:60}),17);
  assert.equal(parseEditTime("00:00:00:30",{fps:"60"}),500);
  assert.equal(parseEditTime("01:00:00:00",{fps:"60"}),3_600_000);
  assert.equal(parseEditTime("01:00:00:00",{fps:"23.976"}),3_603_600);
  assert.equal(parseEditTime("01:00:00:00",{fps:"30000/1001"}),3_603_600);
  assert.equal(parseEditTime("00:00:12.345",{fps:"60"}),12_345);
  assert.throws(()=>parseEditTime("00:00:00:01"));
  assert.throws(()=>parseEditTime("00:00:00:60",{fps:60}));
  assert.throws(()=>validateFrameRate("120"));
});
test("29.97 and 59.94 drop-frame numbering",()=>{
  assert.equal(parseEditTime("00:01:00;02",{fps:"29.97"}),60_060);
  assert.equal(parseEditTime("00:10:00;00",{fps:"29.97"}),599_999);
  assert.equal(parseEditTime("00:01:00;04",{fps:"59.94"}),60_060);
  assert.equal(parseEditTime("01:00:00;00",{fps:"59.94"}),3_599_996);
  for(const tc of ["00:01:00;00","00:01:00;01"])assert.throws(()=>parseEditTime(tc,{fps:"29.97"}));
  assert.throws(()=>parseEditTime("00:01:00;03",{fps:"59.94"}));
  assert.throws(()=>parseEditTime("00:01:00;02",{fps:"30"}));
});
test("CSV and TSV import with header, quoting, and extra columns",()=>{
  const csv='\uFEFF"Start","End","label"\r\n"00:00:10:30","00:00:20:00","intro, cut"\r\n00:30,00:40,';
  assert.deepEqual(parseCuts(csv,{fps:60}),[[10500,20000],[30000,40000]]);
  assert.deepEqual(parseCuts("開始\t終了\tメモ\n00:00,500\t00:02,250\t"),[[500,2250]]);
  assert.deepEqual(parseCuts('start,end\n"00:01,250","00:03,500"'),[[1250,3500]]);
  assert.deepEqual(parseCuts("00:01,250 - 00:03,500"),[[1250,3500]]);
  assert.throws(()=>parseCuts("start,start,end\n00:10,00:20,00:30"));
  assert.throws(()=>parseCuts("start,end\n00:01"));
  assert.throws(()=>parseCuts('start,end\n"00:01,00:02'));
});
test("derive removed intervals from unsorted and overlapping retained ranges",()=>{
  const cuts=cutsFromKeptRanges([[20000,40000],[10000,25000],[50000,60000]],70000);
  assert.deepEqual(cuts,[[0,10000],[40000,50000],[60000,70000]]);
  assert.equal(createTimeline(cuts,70000).editedDuration,40000);
  assert.deepEqual(cutsFromKeptRanges([[0,70000]],70000),[]);
  assert.throws(()=>cutsFromKeptRanges([[0,100]],null));
  assert.throws(()=>cutsFromKeptRanges([],100));
  assert.throws(()=>cutsFromKeptRanges([[50,101]],100));
});
test("frame-coded chapter time and millisecond subtitle clipping",()=>{
  const tl=createTimeline(parseCuts("00:00:01:30 - 00:00:02:00",{fps:60}),5000);
  const remapped=remapChapters(parseChapters("00:00:00:00 Opening\n00:00:03:00 Detail",{fps:60}),tl);
  assert.equal(remapped.items[1].time,2500);
  assert.equal(remapSrt([{start:1400,end:2100,text:"sample"}],tl).items[0].end,1600);
});
