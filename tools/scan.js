const fs=require('fs');const f=fs.readFileSync(process.argv[2]);const seg=f.subarray(0x80,0x80+0x333b00),base=0x100000;
for(let b=0;b<seg.length;b+=0x20000){const c=Array(256).fill(0),s=seg.subarray(b,b+0x20000);for(const x of s)c[x]++;let H=0;for(const n of c)if(n)H-=n/s.length*Math.log2(n/s.length);
let ra=0,pro=0,jal=0;for(let i=0;i+4<=s.length;i+=4){const w=s.readUInt32LE(i);if(w==0x03e00008)ra++;if((w>>>16)==0x27bd&&(w&0x8000))pro++;if(w>>>26==3)jal++}
console.log((base+b).toString(16),'H='+H.toFixed(2),'jr_ra='+ra,'prologues='+pro,'jal='+jal)}
