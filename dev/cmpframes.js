// node cmpframes.js <ffmpeg.exe> <ref dir with ref_%03d.png> <capture dir> <min diff>: match every captured frame to the
// closest reference frame and list the 16x16 blocks that differ
const cp=require('child_process'),fs=require('fs');const [,,ff,ref,cap,minD]=process.argv;const W=640,H=448,SZ=W*H*3;
const dec=(args)=>cp.execFileSync(ff,['-loglevel','error',...args,'-vf','scale=640:448','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:4e9});
const R=dec(['-i',ref+'/ref_%03d.png']);const nR=R.length/SZ;const caps=fs.readdirSync(cap).filter(f=>f.endsWith('.png')).sort();
const tmp=fs.mkdtempSync(cap+'/seq');caps.forEach((f,i)=>fs.copyFileSync(cap+'/'+f,`${tmp}/c${String(i).padStart(4,'0')}.png`));const C=dec(['-i',tmp+'/c%04d.png']);
const thumb=(b,o)=>{const t=new Int32Array(40*28);for(let y=0;y<28;y++)for(let x=0;x<40;x++){let s=0;for(let j=2;j<16;j+=4)for(let i=2;i<16;i+=4)s+=b[o+((y*16+j)*W+x*16+i)*3+1];t[y*40+x]=s/16}return t};
const T=[];for(let i=0;i<nR;i++)T.push(thumb(R,i*SZ));
for(let c=0;c<caps.length;c++){const t=thumb(C,c*SZ);let lum=0;for(const v of t)lum+=v;if(lum<2000)continue;let b=1e18,bi=0;T.forEach((r,i)=>{let d=0;for(let k=0;k<r.length;k++)d+=Math.min(40,Math.abs(r[k]-t[k]));if(d<b){b=d;bi=i}});
 if(b>9000)continue; const bad=[];for(let my=0;my<28;my++)for(let mx=0;mx<40;mx++){let s=0;for(let j=0;j<16;j++)for(let i=0;i<16;i++){const o=((my*16+j)*W+mx*16+i)*3;s+=Math.abs(C[c*SZ+o]-R[bi*SZ+o])+Math.abs(C[c*SZ+o+1]-R[bi*SZ+o+1])+Math.abs(C[c*SZ+o+2]-R[bi*SZ+o+2])}s/=768;if(s>(+minD||12))bad.push([mx,my,Math.round(s)])}
 console.log(caps[c],'ref',bi+1,'thumbdiff',b,'bad blocks',bad.length,bad.slice(0,6).join(' '))}
