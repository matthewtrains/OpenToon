// node strings.js <file> <regex> [min]
const f=require('fs').readFileSync(process.argv[2]),re=new RegExp(process.argv[3]||'.','i'),min=+(process.argv[4]||6);let s=0;
for(let i=0;i<=f.length;i++){const c=f[i];if(i<f.length&&((c>=32&&c<127)||c==9))continue;if(i-s>=min){const t=f.toString('latin1',s,i);if(re.test(t))console.log((s-0x80+0x100000).toString(16),t)}s=i+1}
