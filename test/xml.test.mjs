import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {importTimelineXml,createXmlTimeline} from "../src/xml.mjs";
import {remapChapters,parseChapters,formatChapters,parseSrt,remapSrt,formatSrt} from "../src/timeline.mjs";

const fixture=name=>readFileSync(new URL("../examples/"+name,import.meta.url),"utf8");
const legacy=fixture("cut-only-60fps.xml"), modern=fixture("cut-only-60fps.fcpxml");
const root=new URL("../",import.meta.url);
for(const [kind,xml] of [["xmeml",legacy],["fcpxml",modern]]){
  test(kind+" single-source XML matches expected cuts and subtitle remapping",()=>{
    const plan=importTimelineXml(xml),tl=createXmlTimeline(plan);
    assert.equal(plan.format,kind);assert.equal(plan.fps,"60");assert.equal(plan.ranges.length,3);
    assert.equal(tl.originalDuration,300000);assert.equal(tl.editedDuration,255000);
    assert.deepEqual(tl.cuts,[[30000,45000],[120000,150000]]);
    assert.equal(tl.map(30000),30000);assert.equal(tl.map(45000),30000);assert.equal(tl.isRemoved(45000),false);
    assert.equal(tl.isRemoved(30000),true);assert.equal(tl.map(300000),255000);
    assert.equal(formatChapters(remapChapters(parseChapters(fixture("chapters.txt")),tl).items),"00:00 Opening\n01:00 Arrival\n02:35 Main event\n04:00 Ending");
    const srt="1\n00:00:29,000 --> 00:00:46,000\nBoundary\n\n2\n00:00:31,000 --> 00:00:32,000\nDeleted\n";
    assert.equal(formatSrt(remapSrt(parseSrt(srt),tl).items),"1\n00:00:29,000 --> 00:00:31,000\nBoundary\n");
  });
}
test("fractional NTSC clips map to absolute frame anchors without accumulated drift",()=>{
  const count=3000,frames=count*2;
  let clips="";
  for(let i=0;i<count;i++)clips+=`<asset-clip ref="a" offset="${i*1001}/60000s" start="${i*2*1001}/60000s" duration="1001/60000s"/>`;
  const xml=`<fcpxml><resources><format id="f" frameDuration="1001/60000s"/><asset id="a" hasVideo="1" format="f" duration="${frames*1001}/60000s"/></resources><project><sequence format="f" duration="${count*1001}/60000s"><spine>${clips}</spine></sequence></project></fcpxml>`;
  const p=importTimelineXml(xml),t=createXmlTimeline(p);
  assert.equal(p.fps,"59.94");
  for(let i=0;i<count;i++){const start=Math.round(i*2*1001/60),out=Math.round(i*1001/60);assert.equal(t.map(start),out);assert.equal(t.isRemoved(start),false);assert.equal(t.map(Math.round((i*2+1)*1001/60)),Math.round((i+1)*1001/60));}
  assert.equal(t.map(p.originalDuration),50050);assert.equal(t.editedDuration,50050);
});
test("legacy XML rejects mixed assets, effects, disabled clips, gaps and invalid boundaries",()=>{
  for(const xml of [
    legacy.replace('<file id="demo-media"/>','<file id="other"/>'),
    legacy.replace('<file id="demo-media"/>','<filter/><file id="demo-media"/>'),
    legacy.replace('<start>1800</start>','<start>1801</start>'),
    legacy.replace('<in>2700</in>','<in>2701</in>'),
    legacy.replace('<clipitem id="clip-2">','<clipitem id="clip-2"><enabled>FALSE</enabled>'),
    legacy.replace('</track>','</track><track><clipitem/></track>'),
    legacy.replace('<duration>15300</duration>','<duration>15301</duration>'),
    legacy.replace('<in>0</in>','<in>-1</in>')
  ])assert.throws(()=>importTimelineXml(xml),/XML import/);
});
test("FCPXML rejects reordering, gaps, time maps, frame misalignment, nonzero origins",()=>{
  for(const xml of [
    modern.replace('start="45s"','start="10s"'),
    modern.replace('offset="30s"','offset="31s"'),
    modern.replace('duration="30s"/>','duration="30s"><timeMap/></asset-clip>'),
    modern.replace('duration="30s"/>','duration="1/7s"/>'),
    modern.replace('tcStart="0s"','tcStart="1s"'),
    modern.replace('start="0s" duration="300s"','start="1s" duration="300s"'),
    modern.replace('duration="150s"/>','duration="150s" enabled="0"/>'),
  ])assert.throws(()=>importTimelineXml(xml),/XML import/);
});
test("reject unsupported XML entity declarations, malformed structure and unknown entities",()=>{
  for(const xml of [
    legacy.replace('<!DOCTYPE xmeml>','<!DOCTYPE xmeml [<!ENTITY x SYSTEM "file:///private.txt">]>'),
    legacy.replace('<!DOCTYPE xmeml>','<!DOCTYPE xmeml SYSTEM "https://invalid.example/remote.dtd">'),
    legacy.replace('Fictional cut-only demonstration','&unknown;'),
    legacy.replace('</sequence>','</unrelated>'),legacy+'<extra/>',
    legacy.replace('id="clip-1"','id="clip-1" id="duplicate"')
  ])assert.throws(()=>importTimelineXml(xml),/XML import/);
  assert.equal(importTimelineXml(legacy.replace('Fictional cut-only demonstration','A &amp; B')).ranges.length,3);
});
test("XML CLI works for both formats, rejects contradictory flags",()=>{
  for(const name of ["cut-only-60fps.xml","cut-only-60fps.fcpxml"]){
    const args=["src/cli.mjs","chapters","examples/chapters.txt","--xml","examples/"+name];
    const good=spawnSync(process.execPath,args,{cwd:root,encoding:"utf8"});
    assert.equal(good.status,0,good.stderr);
    assert.equal(good.stdout,"00:00 Opening\n01:00 Arrival\n02:35 Main event\n04:00 Ending\n");
    const bad=spawnSync(process.execPath,[...args,"--fps","30"],{cwd:root,encoding:"utf8"});
    assert.notEqual(bad.status,0);assert.match(bad.stderr,/cannot be combined/);
  }
});
