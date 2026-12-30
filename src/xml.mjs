// Restricted, offline, single-source cut-only interchange importer.
import {validateFrameRate} from "./timeline.mjs";
const fail = message => { throw new Error("XML import: " + message); };
const maxFrame = 20_000_000_000; // longer than any supported timestamp
const attrsOf = node => node.attrs;
function decode(value) {
  if (/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[\da-fA-F]+;)/.test(value)) fail("Unsupported entity.");
  return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (_, key) => {
    const named = {amp:"&",lt:"<",gt:">",quot:'"',apos:"'"};
    if(Object.hasOwn(named,key)) return named[key];
    const c=key.startsWith("#x")?parseInt(key.slice(2),16):Number(key.slice(1));
    if(!Number.isInteger(c)||c>0x10ffff||(c<32&&![9,10,13].includes(c))||(c>=0xd800&&c<=0xdfff)||c===0xfffe||c===0xffff) fail("Invalid character reference.");
    return String.fromCodePoint(c);
  });
}
function parseXml(input) {
  const s=String(input).replace(/^\uFEFF/,"");
  if(s.length>8_000_000||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)) fail("XML exceeds limits or contains invalid characters.");
  const doc={children:[],text:""}, stack=[doc];
  // No external/internal DTDs, processing instructions, or entity expansion.
  const tokens=/<!--[\s\S]*?-->|<\?xml\s[^?]*\?>|<!DOCTYPE\s+(?:xmeml|fcpxml)\s*>|<\/?[A-Za-z_][\w.:-]*(?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*\/?>|[^<]+/gy;
  let pos=0,count=0,doctype=null,declaration=false;
  while(pos<s.length){
    tokens.lastIndex=pos;const m=tokens.exec(s);if(!m)fail("Malformed or unsupported XML syntax.");
    pos=tokens.lastIndex;const p=m[0],parent=stack.at(-1);
    if(p.startsWith("<!--")){if(p.slice(4,-3).includes("--"))fail("Invalid comment.");continue;}
    if(p.startsWith("<?")){if(declaration||doctype||parent!==doc||doc.children.length)fail("Unexpected declaration.");declaration=true;continue;}
    if(p.startsWith("<!")){if(doctype||parent!==doc||doc.children.length)fail("Unexpected DOCTYPE.");doctype=/DOCTYPE\s+(\w+)/.exec(p)[1];continue;}
    if(p.startsWith("</")){if(stack.length===1||p.replace(/^<\/|\s*>$/g,"")!==parent.name)fail("Mismatched closing tag.");stack.pop();continue;}
    if(p[0]!=="<"){const v=decode(p);if(parent===doc&&v.trim())fail("Text outside root.");parent.text+=v;continue;}
    const name=/^<([\w.:-]+)/.exec(p)[1],attrs=Object.create(null);
    for(const e of p.matchAll(/\s+([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)){
      if(Object.hasOwn(attrs,e[1]))fail("Duplicate attribute.");attrs[e[1]]=decode(e[2]??e[3]);
    }
    if(++count>200_000||stack.length>64)fail("XML structure exceeds limits.");
    const node={name,attrs,children:[],text:""};parent.children.push(node);if(!p.endsWith("/>"))stack.push(node);
  }
  if(stack.length!==1||doc.children.length!==1)fail("Incomplete XML or multiple roots.");
  const root=doc.children[0];if(doctype&&doctype!==root.name)fail("Wrong DOCTYPE.");return root;
}
const children=(n,name)=>n.children.filter(c=>c.name===name);
function child(n,name,required=true){
  const a=children(n,name);if(a.length>1||(required&&a.length!==1))fail("Expected exactly one "+name+".");return a[0]??null;
}
function val(n,name,required=true){const a=child(n,name,required);if(!a)return null;if(a.children.length)fail("Expected text in "+name+".");return a.text.trim();}
function only(n,names){if(n.text.trim()||n.children.some(c=>!names.includes(c.name)))fail("Unsupported content in "+n.name+".");}
function frame(v,label){if(!/^\d{1,16}$/.test(v??"")||!Number.isSafeInteger(Number(v))||Number(v)>maxFrame)fail("Invalid "+label+".");return Number(v);}
function rate(n){const r=child(n,"rate"),base=frame(val(r,"timebase"),"timebase"),ntsc=val(r,"ntsc");if(!["TRUE","FALSE"].includes(ntsc))fail("Invalid NTSC flag.");const fps=ntsc==="TRUE"?({24:"23.976",30:"29.97",60:"59.94"})[base]:String(base);if(!fps)fail("Unsupported rate.");validateFrameRate(fps);return fps;}
function zero(n){const tc=child(n,"timecode",false);if(!tc)return;const f=val(tc,"frame",false),s=val(tc,"string",false);if((f===null&&s===null)||(f!==null&&frame(f,"timecode")!==0)||(s!==null&&!/^00:00:00[:;]00$/.test(s)))fail("Non-zero or unknown timecode origin.");}
function enabled(n){const e=val(n,"enabled",false);if(e!==null&&e!=="TRUE")fail("Disabled clips/tracks are unsupported.");}
function legacy(root) {
  const seq=child(root,"sequence");zero(seq);
  const fps=rate(seq),editedFrames=frame(val(seq,"duration"),"sequence duration");
  const video=child(child(seq,"media"),"video");only(video,["format","track"]);
  const tracks=children(video,"track").filter(t=>t.children.some(c=>!["enabled","locked"].includes(c.name)));
  if(tracks.length!==1)fail("Exactly one non-empty video track is required.");
  const track=tracks[0];enabled(track);only(track,["clipitem","enabled","locked"]);
  let cursor=0,id=null,path=null,sourceFrames=null;const ranges=[];
  for(const clip of children(track,"clipitem")){
    only(clip,["name","enabled","duration","rate","start","end","in","out","file","sourcetrack","link","masterclipid","logginginfo","labels","marker","comments","alphatype","pixelaspectratio","anamorphic","fielddominance"]);
    enabled(clip);if(rate(clip)!==fps)fail("Mixed frame rates.");
    const a=frame(val(clip,"in"),"source in"),b=frame(val(clip,"out"),"source out"),start=frame(val(clip,"start"),"timeline start"),end=frame(val(clip,"end"),"timeline end");
    if(start!==cursor||b<=a||end-start!==b-a)fail("Only continuous normal-speed timelines are supported.");
    const file=child(clip,"file");if(!file.attrs.id||(id!==null&&file.attrs.id!==id))fail("Multiple or missing file IDs.");id=file.attrs.id;
    const p=val(file,"pathurl",false),d=val(file,"duration",false);
    if(p!==null){if(!p||(path!==null&&p!==path))fail("Conflicting file paths.");path=p;}
    if(d!==null){const len=frame(d,"source duration");if(sourceFrames!==null&&len!==sourceFrames)fail("Conflicting source durations.");sourceFrames=len;if(rate(file)!==fps)fail("Mixed frame rates.");}
    else if(child(file,"rate",false)&&rate(file)!==fps)fail("Mixed frame rates.");
    zero(file);ranges.push([a,b]);cursor=end;
  }
  if(!path||sourceFrames===null)fail("Source duration and file path are required.");
  if(cursor!==editedFrames)fail("Sequence duration mismatch.");
  return {format:"xmeml",fps,sourceFrames,ranges,editedFrames};
}
function seconds(v){const m=/^(\d{1,18})(?:\/(\d{1,18}))?s$/.exec(v??"");if(!m||BigInt(m[2]??1)===0n)fail("Expected a non-negative rational seconds value.");return [BigInt(m[1]),BigInt(m[2]??1)];}
function toFrames(v,fps){const [a,b]=seconds(v),[n,d]=validateFrameRate(fps),x=a*BigInt(n),y=b*BigInt(d);if(x%y||x/y>BigInt(maxFrame))fail("Time is not frame-aligned or exceeds limits.");return Number(x/y);}
function fcRate(n){const [a,b]=seconds(n.attrs.frameDuration);for(const fps of ["23.976","24","25","29.97","30","50","59.94","60"]){const [n,d]=validateFrameRate(fps);if(a*BigInt(n)===b*BigInt(d))return fps;}fail("Unsupported frame duration.");}
function fcpxml(root) {
  const resources=child(root,"resources"),projects=[];
  function walk(node){if(node.name==="project")projects.push(node);else if(["fcpxml","library","event"].includes(node.name))node.children.forEach(walk);}
  walk(root);if(projects.length!==1)fail("Exactly one project is required.");
  const seq=child(projects[0],"sequence");only(seq,["spine"]);
  const resource=(name,id)=>{const a=children(resources,name).filter(n=>id&&n.attrs.id===id);if(a.length!==1)fail("Missing or ambiguous "+name+" resource.");return a[0];};
  const fps=fcRate(resource("format",seq.attrs.format));
  if(toFrames(seq.attrs.tcStart??"0s",fps)!==0)fail("Non-zero sequence timecode.");
  const editedFrames=toFrames(seq.attrs.duration,fps),spine=child(seq,"spine");only(spine,["asset-clip"]);
  let cursor=0,id=null,sourceFrames=null;const ranges=[];
  for(const clip of spine.children){
    only(clip,[]); // nested clips and retiming elements deliberately unsupported
    if((clip.attrs.enabled!==undefined&&clip.attrs.enabled!=="1")||(clip.attrs.lane!==undefined&&clip.attrs.lane!=="0"))fail("Disabled or connected clip.");
    const asset=resource("asset",clip.attrs.ref),a=attrsOf(asset);
    if(id!==null&&id!==a.id)fail("Multiple source assets.");id=a.id;
    if(a.hasVideo!=="1"||fcRate(resource("format",a.format))!==fps)fail("Expected same-rate video asset.");
    if(toFrames(a.start??"0s",fps)!==0)fail("Non-zero source timecode.");
    sourceFrames=toFrames(a.duration,fps);
    const offset=toFrames(clip.attrs.offset??"0s",fps),start=toFrames(clip.attrs.start??"0s",fps),len=toFrames(clip.attrs.duration,fps);
    if(offset!==cursor||len<=0)fail("Timeline must be continuous with positive clip durations.");
    ranges.push([start,start+len]);cursor+=len;
  }
  if(cursor!==editedFrames)fail("Sequence duration mismatch.");
  return {format:"fcpxml",fps,sourceFrames,ranges,editedFrames};
}
function ms(frames,fps){const [n,d]=validateFrameRate(fps),m=Number((BigInt(frames)*1000n*BigInt(d)+BigInt(Math.floor(n/2)))/BigInt(n));if(m>359999999999)fail("Duration exceeds timestamp limit.");return m;}
export function importTimelineXml(text){
  const root=parseXml(text),plan=root.name==="xmeml"?legacy(root):root.name==="fcpxml"?fcpxml(root):fail("Expected xmeml or fcpxml.");
  const {fps,sourceFrames,ranges,editedFrames}=plan;let previous=0,total=0;
  if(!sourceFrames||!ranges.length)fail("Missing source duration or clips.");
  for(const [a,b] of ranges){if(a<previous||b<=a||b>sourceFrames)fail("Overlapping, reordered or out-of-range source clips.");previous=b;total+=b-a;}
  if(total!==editedFrames)fail("Edited duration mismatch.");
  return Object.freeze({...plan,ranges:Object.freeze(ranges.map(r=>Object.freeze(r))),kept:Object.freeze(ranges.map(r=>Object.freeze(r.map(f=>ms(f,fps))))),originalDuration:ms(sourceFrames,fps),editedDuration:ms(editedFrames,fps)});
}
// Exact frame anchors prevent accumulating rounding error across many cuts.
export function createXmlTimeline(plan) {
  const {fps,sourceFrames,ranges,editedFrames,originalDuration,editedDuration}=plan;
  const time=f=>ms(f,fps);let prev=0,out=0;const segments=[],cuts=[];
  function addCut(a,b){const start=time(a),end=time(b);cuts.push(Object.freeze([start,end]));segments.push({start,end,anchor:time(out),removed:true});}
  for(const [a,b] of ranges){
    if(prev<a)addCut(prev,a);
    segments.push({start:time(a),end:time(b),anchor:time(out),outEnd:time(out+b-a),offset:time(a-out),removed:false});
    out+=b-a;prev=b;
  }
  if(prev<sourceFrames)addCut(prev,sourceFrames);
  function locate(t){if(!Number.isSafeInteger(t)||t<0||t>originalDuration)throw new Error("Time is outside original duration.");let lo=0,hi=segments.length;while(lo<hi){const mid=(lo+hi)>>>1;if(segments[mid].end<=t)lo=mid+1;else hi=mid;}return segments[lo];}
  return Object.freeze({cuts:Object.freeze(cuts),originalDuration,editedDuration,removedDuration:originalDuration-editedDuration,map(t){const s=locate(t);if(!s)return time(editedFrames);if(s.removed||t===s.start)return s.anchor;return Math.max(s.anchor,Math.min(s.outEnd,t-s.offset));},isRemoved(t){return locate(t)?.removed??false;}});
}
