const fs=require('fs');const f=fs.readFileSync(process.argv[2]);const h=x=>x.toString(16).padStart(8,'0');
console.log('magic',f.toString('latin1',1,4),'type',f.readUInt16LE(16),'machine',f.readUInt16LE(18),'entry',h(f.readUInt32LE(24)),'flags',h(f.readUInt32LE(36)));
const po=f.readUInt32LE(28),so=f.readUInt32LE(32),pn=f.readUInt16LE(44),sn=f.readUInt16LE(48),sx=f.readUInt16LE(50);
for(let i=0;i<pn;i++){const w=[...Array(8)].map((_,k)=>h(f.readUInt32LE(po+32*i+4*k)));console.log('PH',i,'type',w[0],'off',w[1],'va',w[2],'fsz',w[4],'msz',w[5],'fl',w[6])}
if(sn){const s0=f.readUInt32LE(so+40*sx+16);for(let i=0;i<sn;i++){const q=so+40*i;let a=s0+f.readUInt32LE(q),e=a;while(f[e])e++;console.log('SH',i,f.toString('latin1',a,e).padEnd(22),'type',h(f.readUInt32LE(q+4)),'va',h(f.readUInt32LE(q+12)),'off',h(f.readUInt32LE(q+16)),'size',h(f.readUInt32LE(q+20)))}}
