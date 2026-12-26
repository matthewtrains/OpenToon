// node genconfig.js <elf> <functions.csv> <analyzer.toml> <outDir> <config.toml> [extra-stubs.txt]
// Takes only the SDK name matches from the analyzer; its "self-modifying code" patches are false positives.
const fs=require('fs'),path=require('path');const [,,elf,csv,an,out,cfg,extra]=process.argv;const abs=p=>path.resolve(p).replace(/\\/g,'/');
const t=fs.readFileSync(an,'utf8');const m=/^stubs = \[([\s\S]*?)^\]/m.exec(t);
const map=new Map([...m[1].matchAll(/"([^"@]+)@(0x[0-9A-Fa-f]+)"/g)].map(x=>[+x[2],x[1]]));
if(extra&&fs.existsSync(extra))for(const l of fs.readFileSync(extra,'utf8').split(/\r?\n/)){const q=/^\s*(-?)(\w*)@(0x[0-9A-Fa-f]+)/.exec(l);if(q){q[1]?map.delete(+q[3]):map.set(+q[3],q[2])}}
const starts=new Set(fs.readFileSync(csv,'utf8').split('\n').slice(1).map(l=>+l.split(',')[1]));
for(const [a,n] of map)if(!starts.has(a))console.log('note: stub not a mapped function start:',n,a.toString(16));
fs.writeFileSync(cfg,`[general]
input = "${abs(elf)}"
ghidra_output = "${abs(csv)}"
output = "${abs(out)}/"
single_file_output = false
output_worker_threads = 0
patch_syscalls = false
patch_cop0 = false
patch_cache = true
jalr_local_fallback = false
stubs = [
${[...map].sort((a,b)=>a[0]-b[0]).map(([a,n])=>`  "${n}@0x${a.toString(16).padStart(8,'0')}",`).join('\n')}
]
`);console.log('stubs',map.size);
