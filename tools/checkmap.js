// node checkmap.js <elf> <functions.csv>: independent sanity check of the function map
const fs=require("fs"),f=fs.readFileSync(process.argv[2]);const W=a=>f.readUInt32LE(a-0x100000+0x80),h=x=>(x>>>0).toString(16).padStart(8,"0");
const r=fs.readFileSync(process.argv[3],"utf8").trim().split("\n").slice(1).map(l=>l.split(",")).map(x=>[+x[1],+x[2]]);
let pe=0x100000,nz=0,ov=[],odd=[],gaps=[];for(const [s,e] of r){if(s<pe)ov.push([h(s),h(pe)]);if(s-pe<0x20000){let n=0;for(let a=pe;a<s;a+=4)if(W(a))n++;if(n){nz+=n;gaps.push(h(pe)+"-"+h(s)+":"+n)}}pe=e;
 const w=W(e-8);if(!(w==0x03e00008||w>>>26==2||w>>>16==0x1000||(w&0xfc1fffff)==8||W(e-4)==0x42000018))odd.push(h(s)+"-"+h(e))}
const st=new Set(r.map(x=>x[0])),lost=new Map();for(const [s,e] of r)for(let a=s;a<e;a+=4){const w=W(a);if(w>>>26==3){const t=(w&0x3ffffff)*4;if(!st.has(t))lost.set(h(t),(lost.get(h(t))||0)+1)}}
if(lost.size)process.exitCode=1;console.log({callsToUnmappedAddresses:[...lost],functions:r.length,overlaps:ov,uncoveredNonzeroWords:nz,gaps:gaps.slice(0,12),noTerminator:odd});
