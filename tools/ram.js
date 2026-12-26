// node ram.js <ram.bin> <expr>...  expr: hex address with optional derefs, e.g. "3d8f44*+308*" ; prints 24 words with guesses
const fs=require('fs');const m=fs.readFileSync(process.argv[2]);const W=a=>m.readUInt32LE(a&0x1fffffc);
const str=a=>{if(a<0x100000||a>=0x2000000)return'';let s='';for(let i=0;i<60;i++){const c=m[a+i];if(!c)break;if(c<32||c>126)return'';s+=String.fromCharCode(c)}return s.length>2?JSON.stringify(s):''};
for(const e of process.argv.slice(3)){const [ex,cnt]=e.split(':');let a=0;for(const t of ex.match(/[0-9a-f]+|\*|\+/gi)){if(t=='*')a=W(a);else if(t!='+')a+=parseInt(t,16)}
console.log(`== ${e} @${a.toString(16)} ${str(a)}`);for(let i=0;i<(+cnt||24);i++){const w=W(a+i*4),f=m.readFloatLE((a+i*4)&0x1fffffc);const af=Math.abs(f);let g=str(w);if(!g&&w>=0x100000&&w<0x2000000&&str(W(w)))g='->'+str(W(w));console.log(`+${(i*4).toString(16).padStart(3)}: ${w.toString(16).padStart(8,'0')} ${af>1e-5&&af<1e7?f.toPrecision(5):''} ${g}`)}}
