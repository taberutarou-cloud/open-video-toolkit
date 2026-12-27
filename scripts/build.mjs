import {readFileSync,writeFileSync} from "node:fs";
const root=new URL("../",import.meta.url);
const core=readFileSync(new URL("src/timeline.mjs",root),"utf8").replace(/^export /gm,"");
const html=readFileSync(new URL("src/index.template.html",root),"utf8");
if(!html.includes("// -- CORE --")) throw new Error("Missing core placeholder.");
writeFileSync(new URL("index.html",root),html.replace("// -- CORE --",()=>core));
