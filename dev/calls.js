// node calls.js <hex> [depth]: call tree with sizes and counts of MMI (128-bit integer) and COP2 (VU0) instructions
const fs=require('fs'),path=require('path');const root=path.join(__dirname,'..');const f=fs.readFileSync(root+'/game/SLUS_218.18');const W=a=>a>=0x100000&&a<0x433b00?f.readUInt32LE(a-0x100000+0x80):0;
const fns=new Map(fs.readFileSync(root+'/game/functions.csv','utf8').split('\n').slice(1).filter(Boolean).map(l=>{const x=l.split(',');return[+x[1],+x[2]]}));
const names=new Map([...fs.readFileSync(root+'/game/config.toml','utf8').matchAll(/"(\w+)@0x([0-9a-f]+)"/g)].map(m=>[parseInt(m[2],16),m[1]]));
const max=+process.argv[3]||3,seen=new Set();
(function go(s,d){const e=fns.get(s)||s;let m=0,c=0;const r=new Set();for(let a=s;a<e;a+=4){const w=W(a),o=w>>>26;if(o==28)m++;if(o==18)c++;if(o==3||o==2){const t=(w&0x3ffffff)<<2;if(t<s||t>=e)r.add(t)}}
console.log(' '.repeat(d*2)+s.toString(16),names.get(s)||'',`${(e-s)/4}w`+(m?` mmi${m}`:'')+(c?` cop2:${c}`:'')+(seen.has(s)?' (seen)':''));if(d<max&&!seen.has(s)&&!names.has(s)){seen.add(s);r.forEach(t=>go(t,d+1))}})(parseInt(process.argv[2],16),0);
