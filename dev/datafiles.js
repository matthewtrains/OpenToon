// node datafiles.js <disc.iso> <run log>: names the DATA.ISO files behind the seeks in a PS2X_TRACE_FILES log
// node datafiles.js <disc.iso>            : lists DATA.ISO (offset size name)
const fs=require('fs');const fd=fs.openSync(process.argv[2],'r');const rd=(o,n)=>{const b=Buffer.alloc(n);fs.readSync(fd,b,0,n,o);return b};
const dir=(base,lba,size)=>{const b=rd(base+lba*2048,size),r=[];for(let p=0;p+33<b.length;){const l=b[p];if(!l){p=(Math.floor(p/2048)+1)*2048;continue}const n=b[p+32],nm=b.toString('latin1',p+33,p+33+n);if(!(n==1&&b[p+33]<2))r.push({lba:b.readUInt32LE(p+2),size:b.readUInt32LE(p+10),dir:!!(b[p+25]&2),name:nm.split(';')[0]});p+=l}return r};
const root=base=>{const v=rd(base+32768,2048);return dir(base,v.readUInt32LE(158),v.readUInt32LE(166))};
const base=root(0).find(f=>f.name=='DATA.ISO').lba*2048;const all=[];
const walk=(l,p)=>{for(const f of l){all.push({...f,name:p+f.name});if(f.dir)walk(dir(base,f.lba,f.size),p+f.name+'/')}};walk(root(base),'');
if(!process.argv[3]){for(const f of all)if(!f.dir)console.log(f.lba*2048,f.size,f.name);process.exit()}
let cur=null,n=0;const flush=()=>{if(cur)console.log(cur,'bytes read',n)};
for(const l of fs.readFileSync(process.argv[3],'latin1').split('\n')){let m;if(m=/\[file\] seek fd=\d+ .*-> (\d+)/.exec(l)){const o=+m[1];const f=all.find(f=>o>=f.lba*2048&&o<f.lba*2048+f.size);flush();cur=f?`${f.name}${f.dir?' (directory)':''} @${o-f.lba*2048} of ${f.size}`:'@'+o;n=0}else if(m=/\[file\] read .*-> (\d+)/.exec(l))n+=+m[1]}flush();
