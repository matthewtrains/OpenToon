// node find-vu.js <elf>: VU1 programs (MPG uploads) stored in the executable, for a game's vu1.txt: address of the payload, where it goes, size
const fs=require('fs');const f=fs.readFileSync(process.argv[2]),off=f.readUInt32LE(56),va=f.readUInt32LE(60),n=f.readUInt32LE(68);const W=a=>f.readUInt32LE(a-va+off);
const out=[];for(let a=va;a+16<va+n;a+=4){const v=W(a);if(v>>>24!==0x4a||(a+4)&7)continue;const c=((v>>>16)&255)||256,at=v&0xffff;if(at+c>2048||a+4+c*8>va+n)continue;
 // upper words of microcode: the top 5 bits are flags, bits 25-28 are zero for most; the lower word is an opcode
 let ok=0;for(let i=0;i<c;i++){const u=W(a+8+i*8);if((u>>>25&3)===0)ok++}if(ok<c*0.98)continue;const p=out[out.length-1];if(p&&p.end<=a&&a-p.end<64&&at===p.at+p.count){p.count+=c;p.end=a+4+c*8}else out.push({p:a+4,at,count:c,end:a+4+c*8});a+=c*8}
for(const x of out)console.log(x.p.toString(16),'to',(x.at*8).toString(16),'bytes',(x.count*8).toString(16));
