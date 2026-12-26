// ELF=<elf> CSV=<functions.csv> node refs.js <text or hex address>...: where code builds the address of a string, with the function around it
const fs=require('fs'),f=fs.readFileSync(process.env.ELF),off=f.readUInt32LE(56),n=f.readUInt32LE(68),W=a=>f.readUInt32LE(a-0x100000+off);
const fn=fs.readFileSync(process.env.CSV,'utf8').split('\n').slice(1).filter(Boolean).map(l=>l.split(',').slice(1,3).map(Number)),top=fn[fn.length-1][1];
for(const q of process.argv.slice(2)){let T=/^[0-9a-f]{6}$/.test(q)?[parseInt(q,16)]:[];if(!T.length)for(let p=-1;(p=f.indexOf(q,p+1,'latin1'))>=0;){let s=p;while(f[s-1])s--;T.push(s-off+0x100000)}
 for(const t of new Set(T))for(let a=0x100000;a<top;a+=4){const w=W(a);if(w>>>26!==15)continue;for(let b=a+4;b<a+60;b+=4){const v=W(b);if(v>>>26===9&&(v>>>21&31)===(w>>>16&31)&&((w<<16)+(v<<16>>16))>>>0===t){const o=fn.find(x=>b>=x[0]&&b<x[1]);console.log(q,t.toString(16),'at',b.toString(16),'in',o&&o.map(x=>x.toString(16)).join('-'));break}}}}
