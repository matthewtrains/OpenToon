// node carry-stubs.js <game A folder> <analyzer.toml of B> <match.json from match.js> <out: folder of B>
// Writes B's analyzer.toml (names only) and a stubs.txt with the decisions made for A, wherever the same SDK code is in B.
const fs=require('fs');const [,,A,bt,mj,out]=process.argv,m=new Map(JSON.parse(fs.readFileSync(mj)).map(([a,b,h])=>[a,[b,h]]));
const names=f=>new Map([.../^stubs = \[([\s\S]*?)^\]/m.exec(fs.readFileSync(f,'utf8'))[1].matchAll(/"([^"@]+)@(0x[0-9A-Fa-f]+)"/g)].map(x=>[+x[2],x[1]]));const h=a=>'0x'+a.toString(16).padStart(8,'0');
const a=names(A+'/analyzer.toml'),b=names(bt),lost=[],differ=[];
for(const [at,n] of a){const t=m.get(at);if(!t){lost.push(n);continue}const old=b.get(t[0]);if(old&&old!==n)differ.push(`${old} -> ${n} ${h(t[0])} ${t[1]}`);b.set(t[0],n)}
let txt='',miss=[];for(const l of fs.readFileSync(A+'/stubs.txt','utf8').split(/\r?\n/)){const q=/^\s*(-?)(\w*)@(0x[0-9A-Fa-f]+)/.exec(l);if(!q){txt+=l+'\n';continue}const t=m.get(+q[3]);if(t)txt+=`${q[1]}${q[2]}@${h(t[0])}\n`;else{const same=q[1]&&[...b].filter(([,n])=>n===q[2]);if(same&&same.length===1)txt+=`-${q[2]}@${h(same[0][0])}\n`;else miss.push(q[1]+q[2]+'@'+q[3])}}
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(out+'/analyzer.toml','# SDK functions recognized by ps2xAnalyzer and by dev/match.js: names and addresses only. stubs.txt corrects this list.\nstubs = [\n'+[...b].sort((x,y)=>x[0]-y[0]).map(([x,n])=>`  "${n}@${h(x)}",\n`).join('')+']\n');fs.writeFileSync(out+'/stubs.txt',txt);
console.log(b.size,'names;','not in B:',lost.join(' '));console.log('renamed:',differ.join('; '));console.log('decisions without a place:',miss.join(' '));
