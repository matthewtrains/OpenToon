// Usage: node iso.js <iso> ls | node iso.js <iso> x <PATH/IN/ISO> <outfile> | node iso.js <iso> elf
const fs=require('fs');const [,,iso,cmd,a,b]=process.argv;const fd=fs.openSync(iso,'r');
function rd(off,len){const B=Buffer.alloc(len);let o=0;while(o<len){const r=fs.readSync(fd,B,o,len-o,off+o);if(r<=0)throw Error('short read');o+=r}return B}
function dir(base,lba,size){const d=rd(base+lba*2048,Math.ceil(size/2048)*2048),r=[];let p=0;while(p<size){const n=d[p];if(!n){p=(Math.floor(p/2048)+1)*2048;continue}
 const nl=d[p+32];if(!(nl==1&&d[p+33]<2))r.push({name:d.toString('latin1',p+33,p+33+nl).replace(/;1$/,''),lba:d.readUInt32LE(p+2),size:d.readUInt32LE(p+10),dir:!!(d[p+25]&2)});p+=n}return r}
function walk(base,lba,size,pre,out){for(const e of dir(base,lba,size)){e.path=pre+e.name;out.push(e);if(e.dir)walk(base,e.lba,e.size,e.path+'/',out)}return out}
function root(base){const p=rd(base+16*2048,2048);if(p.toString('latin1',1,6)!='CD001')return null;return walk(base,p.readUInt32LE(158),p.readUInt32LE(166),'',[])}
const files=root(0);
if(cmd=='ls'){for(const e of files)console.log(String(e.size).padStart(11),String(e.lba).padStart(8),e.path+(e.dir?'/':''));
 const D=files.find(e=>e.path=='DATA.ISO');if(D){const n=root(D.lba*2048);console.log('--- nested DATA.ISO:',n?n.length+' entries':'not ISO9660, head '+rd(D.lba*2048,64).toString('hex'));if(n){const ex={};for(const e of n)if(!e.dir){const k=e.name.split('.').pop();ex[k]=ex[k]||[0,0];ex[k][0]++;ex[k][1]+=e.size}console.log(ex);for(const e of n.slice(0,60))console.log(String(e.size).padStart(11),String(e.lba).padStart(8),e.path)}}}
if(cmd=='x'){const e=files.find(e=>e.path==a);const o=fs.openSync(b,'w');for(let p=0;p<e.size;p+=1<<24)fs.writeSync(o,rd(e.lba*2048+p,Math.min(1<<24,e.size-p)));fs.closeSync(o);console.log(b,e.size)}
