// node dis.js <start hex> [end hex|count] : small R5900 disassembler for reading the guest code, with strings and names
const fs=require('fs'),path=require('path');const root=path.join(__dirname,'..');const E=process.env.ELF,f=fs.readFileSync(E||root+'/game/SLUS_218.18'),OFF=f.readUInt32LE(56),TOP=0x100000+f.readUInt32LE(68); // ELF, CSV, GP: another game
const W=a=>a>=0x100000&&a+4<=TOP?f.readUInt32LE(a-0x100000+OFF):0;const R='zero at v0 v1 a0 a1 a2 a3 t0 t1 t2 t3 t4 t5 t6 t7 s0 s1 s2 s3 s4 s5 s6 s7 t8 t9 k0 k1 gp sp fp ra'.split(' ');
const names=new Map();try{for(const m of fs.readFileSync(root+'/game/config.toml','utf8').matchAll(/"(\w+)@0x([0-9a-f]+)"/g))names.set(parseInt(m[2],16),m[1])}catch{}
const fns=fs.readFileSync(process.env.CSV||root+'/game/functions.csv','utf8').split('\n').slice(1).filter(Boolean).map(l=>{const x=l.split(',');return[+x[1],+x[2]]});
const h=x=>(x>>>0).toString(16),sx=x=>(x<<16)>>16;const str=a=>{let s='';for(let i=0;i<60;i++){const c=f[a-0x100000+OFF+i];if(!c)break;if((c<32||c>126)&&c!=10)return'';s+=String.fromCharCode(c)}return s.length>2?JSON.stringify(s):''};
const GP=process.env.GP?parseInt(process.env.GP,16):0x3e08f0;const nm=a=>names.has(a)?names.get(a):'sub_'+h(a);
let s=parseInt(process.argv[2],16),e;if(process.argv[3]&&process.argv[3].length>4)e=parseInt(process.argv[3],16);else{const fn=fns.find(([a,b])=>s>=a&&s<b);if(!process.argv[3]&&fn){s=fn[0];e=fn[1]}else e=s+4*parseInt(process.argv[3]||'40')}
const I={8:'addi',9:'addiu',10:'slti',11:'sltiu',12:'andi',13:'ori',14:'xori',24:'daddi',25:'daddiu'},M={26:'ldl',27:'ldr',30:'lq',31:'sq',32:'lb',33:'lh',34:'lwl',35:'lw',36:'lbu',37:'lhu',38:'lwr',39:'lwu',40:'sb',41:'sh',42:'swl',43:'sw',44:'sdl',45:'sdr',46:'swr',47:'cache',49:'lwc1',51:'pref',54:'lqc2',55:'ld',57:'swc1',62:'sqc2',63:'sd'};
const S={0:'sll',2:'srl',3:'sra',4:'sllv',6:'srlv',7:'srav',8:'jr',9:'jalr',10:'movz',11:'movn',12:'syscall',13:'break',15:'sync',16:'mfhi',17:'mthi',18:'mflo',19:'mtlo',20:'dsllv',24:'mult',25:'multu',26:'div',27:'divu',32:'add',33:'addu',34:'sub',35:'subu',36:'and',37:'or',38:'xor',39:'nor',42:'slt',43:'sltu',45:'daddu',47:'dsubu',56:'dsll',58:'dsrl',59:'dsra',60:'dsll32',62:'dsrl32',63:'dsra32'};
let hi={};for(let a=s;a<e;a+=4){const w=W(a),op=w>>>26,rs=w>>>21&31,rt=w>>>16&31,rd=w>>>11&31,sa=w>>>6&31,im=sx(w),bt=h(a+4+im*4);let t='';
if(!w)t='nop';else if(op==0){const fn=w&63;t=S[fn]||'special.'+fn;if(fn==8)t+=' '+R[rs];else if(fn==9)t+=' '+R[rs];else if([0,2,3,56,58,59,60,62,63].includes(fn))t+=` ${R[rd]},${R[rt]},${sa}`;else if(fn==45&&!rt)t=`move ${R[rd]},${R[rs]}`;else if(fn!=12&&fn!=15)t+=` ${R[rd]},${R[rs]},${R[rt]}`}
else if(op==2||op==3)t=(op==2?'j ':'jal ')+nm((w&0x3ffffff)<<2);else if(op==15){t=`lui ${R[rt]},0x${h(w&0xffff)}`;hi[rt]=(w&0xffff)<<16}
else if(op>=4&&op<=7||op>=20&&op<=23)t=['beq','bne','blez','bgtz'][op&3]+(op>7?'l':'')+` ${R[rs]},${R[rt]},${bt}`;else if(op==1)t=(['bltz','bgez','bltzl','bgezl'][rt&3])+(rt&16?'al':'')+` ${R[rs]},${bt}`;
else if(I[op]){t=`${I[op]} ${R[rt]},${R[rs]},${im}`;if(op==9&&hi[rs]!==undefined){const x=hi[rs]+im;t+=`  ; ${h(x)} ${str(x)}`;hi[rt]=undefined}else if(op==9&&rs==28)t+=`  ; ${h(GP+im)} ${str(GP+im)}`}
else if(M[op]){t=`${M[op]} ${op==49||op==57?'f'+rt:op==54||op==62?'vf'+rt:R[rt]},${im}(${R[rs]})`;if(hi[rs]!==undefined)t+=`  ; [${h(hi[rs]+im)}]`;else if(rs==28)t+=`  ; [${h(GP+im)}]`}
else if(op==17){t=rs==0?`mfc1 ${R[rt]},f${rd}`:rs==4?`mtc1 ${R[rt]},f${rd}`:rs==8?`bc1${rt&1?'t':'f'} ${bt}`:`cop1.${rs}.${w&63} f${sa},f${rd},f${rt}`}else t='op'+op+' '+h(w);
console.log(h(a)+': '+t)}
