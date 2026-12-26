// node wavlevel.js <file.wav> [seconds per line]: peak and RMS level of a 16-bit stereo capture over time
const F=require('fs');const b=F.readFileSync(process.argv[2]);const step=(+process.argv[3]||2)*48000*4;
for(let o=44,i=0;o<b.length;o+=step,i++){let p=0,s=0,n=0;for(let q=o;q+1<Math.min(o+step,b.length);q+=2){const v=b.readInt16LE(q);p=Math.max(p,Math.abs(v));s+=v*v;n++}console.log(((o-44)/192000).toFixed(0).padStart(4)+'s peak',String(p).padStart(6),'rms',Math.sqrt(s/n).toFixed(0).padStart(6))}
