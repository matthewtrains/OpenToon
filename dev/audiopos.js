// node audiopos.js <capture.wav> <reference.wav> <from s> <to s>: where in the reference each 0.1 s of the capture comes from
const F=require('fs');const rd=(p)=>{const b=F.readFileSync(p);const n=(b.length-44)>>2,a=new Float32Array(n/8|0);for(let i=0;i<a.length;i++){let s=0;for(let k=0;k<8;k++)s+=b.readInt16LE(44+(i*8+k)*4)+b.readInt16LE(46+(i*8+k)*4);a[i]=s/16}return a};
const R=6000,c=rd(process.argv[2]),r=rd(process.argv[3]),t0=+process.argv[4],t1=+process.argv[5],W=600;
const corr=(o,p)=>{let xy=0,xx=0,yy=0;for(let i=0;i<W;i++){const x=c[o+i],y=r[p+i];xy+=x*y;xx+=x*x;yy+=y*y}return xx<W*4||yy<W*4?0:xy/Math.sqrt(xx*yy)};
let pos=-1,line=[];for(let t=t0;t<t1;t+=0.1){const o=Math.round(t*R);if(o+W>c.length)break;let best=0,bp=-1;const scan=(a,b,s)=>{for(let p=Math.max(0,a);p<Math.min(b,r.length-W);p+=s){const k=corr(o,p);if(k>best){best=k;bp=p}}};
 if(pos>=0)scan(pos+W-6,pos+W+7,1);if(best<0.8){scan(0,r.length-W,1)}
 if(best<0.5){line.push(t.toFixed(1)+':?');pos=-1;continue}const jump=pos>=0?(bp-pos-W)/R*1000:0;if(pos<0||Math.abs(jump)>2)line.push(`${t.toFixed(1)}s=ref ${(bp/R).toFixed(3)} (${best.toFixed(2)}${pos>=0?', jump '+jump.toFixed(0)+'ms':''})`);pos=bp}
console.log(line.length+' notes:',line.slice(0,60).join('  '));if(pos>=0)console.log('last position',(pos/R).toFixed(2));
