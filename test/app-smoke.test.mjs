import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {spawnSync} from "node:child_process";

test("standalone app logic works with a minimal document stub",()=>{
  const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  const nodes=new Map();
  const makeNode=()=>({value:"",textContent:"",style:{},disabled:false,children:[],setAttribute(){},replaceChildren(){this.children=[]},append(x){this.children.push(x)},select(){}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,makeNode());return nodes.get(id)};
  const doc={getElementById:get,documentElement:{lang:""},querySelectorAll:()=>[],createElement:makeNode};
  const context=vm.createContext({document:doc,navigator:{language:"ja-JP"},confirm:()=>true,console,URL,Blob,setTimeout});
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,2);
  for(const script of scripts) vm.runInContext(script[1],context);
  get("sample").onclick();
  assert.equal(get("output").value,"00:00 はじまり\n01:00 到着\n02:35 メインイベント\n04:00 終わり");
  get("lang").onchange({target:{value:"en"}});
  assert.equal(doc.documentElement.lang,"en");
  get("srtMode").onclick();
  get("sample").onclick();
  assert.match(get("output").value,/00:01:45,000 --> 00:01:50,500/);
  assert.doesNotMatch(get("output").value,/This part will be removed/);
  get("cuts").value="01:00 - 00:59";
  get("cuts").oninput();
  assert.match(get("notice").textContent,/Input error/);
  assert.equal(get("save").disabled,true);
  get("clear").onclick();
  assert.equal(get("source").value,"");
  assert.equal(get("output").value,"");
});

test("CLI writes result and diagnostics to separate streams",()=>{
  const root=new URL("../",import.meta.url);
  const result=spawnSync(process.execPath,["src/cli.mjs","chapters","examples/chapters.txt","--cuts","examples/cuts.txt","--duration","05:00"],{cwd:root,encoding:"utf8"});
  assert.equal(result.status,0);
  assert.equal(result.stdout,"00:00 Opening\n01:00 Arrival\n02:35 Main event\n04:00 Ending\n");
  assert.match(result.stderr,/Kept 4; removed 1/);
});
