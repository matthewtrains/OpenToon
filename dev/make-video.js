// node make-video.js <film folder> <drive> <out.mp4> [height]: before-and-after video out of two films of the same drive
const { execFileSync } = require("child_process"), fs = require("fs"), path = require("path");
const [folder, drive, out, H = 2160] = process.argv.slice(2), h = +H, W = h * 16 / 9;
const FF = process.env.FFMPEG || path.join(require("os").homedir(), "OpenToon/build/globs-of-doom/objects/ThirdParty/ffmpeg-prefix/src/ffmpeg_external/bin/ffmpeg.exe");
const parts = [[2.4, 5.2], [9.6, 76.0]], total = parts.reduce((s, p) => s + p[1] - p[0], 0), card = 3.5;
// Where the dividing line is: [second, part of the width]. Classic is left of it.
const keys = [[0, 1], [4, 1], [6.5, 0], [13, 0], [15, 0.5], [24, 0.5], [26, 0.2], [29, 0.8], [31, 0.5], [40, 0.5], [42, 0], [48, 0], [50, 1], [53, 1], [55, 0.5], [62, 0.5], [64, 0], [200, 0]];
let line = "0";
for (let i = keys.length - 2; i >= 0; i--) {
  const [a, x] = keys[i], [b, y] = keys[i + 1], u = `((t-${a})/${b - a})`;
  line = `if(lt(t,${b}),${x === y ? x : `${x}+(${(y - x).toFixed(3)})*${u}*${u}*(3-2*${u})`},${line})`;
}
const X = `2*floor(${W / 2}*(${line}))`;
const log = fs.readFileSync(path.join(folder, `${drive}_enh.txt`), "utf8").trim().split("\n").map(l => l.split(" ").map(Number));
const soundAt = seconds => log[Math.round(seconds * 60)][1] / 48000;
const text = (s, size, x, y, extra = "") => `drawtext=fontfile=font.ttf:text='${s}':fontsize=${Math.round(size * h)}:fontcolor=white:x=${x}:y=${y}${extra}`;
const label = (s, x) => text(s, 0.034, `${x}*w-tw/2`, `${0.925 * h}-th/2`, `:box=1:boxcolor=black@0.55:boxborderw=${Math.round(0.014 * h)}`);
const cut = (input, name, tail) => parts.map((p, i) => `[${input}]trim=${p[0]}:${p[1]},setpts=PTS-STARTPTS[${name}${i}];`).join("") + parts.map((_, i) => `[${name}${i}]`).join("") + `concat=n=${parts.length},scale=${W}:${h}:flags=lanczos,setsar=1,${tail}[${name}];`;
let g = cut("0:v", "clas", label("CLASSIC", 0.27)) + cut("1:v", "enh", label("ENHANCED", 0.73) + `,pad=${2 * W}:${h}:0:0,crop=${W}:${h}:'${X}':0`);
g += `color=white:s=${Math.round(h / 360) * 2}x${h}:r=60[bar];[clas][enh]overlay=x='${X}':y=0:shortest=1[both];[both][bar]overlay=x='if(between(${X},3,${W - 3}),${X}-w/2,-w)':y=0:shortest=1,fade=t=in:d=0.5,fade=t=out:st=${total - 0.6}:d=0.6[race];`;
g += `color=0x0b1220:s=${W}x${h}:r=60:d=${card},${text("OpenToon", 0.13, "(w-tw)/2", `${0.40 * h}-th/2`)},${text("Creature from the Krusty Krab, running natively on PC", 0.034, "(w-tw)/2", `${0.54 * h}`)},${text("Same lap, replayed in Classic and Enhanced. Work in progress.", 0.026, "(w-tw)/2", `${0.60 * h}`)},fade=t=in:d=0.4,fade=t=out:st=${card - 0.5}:d=0.5,setsar=1[card];[race][card]concat=n=2,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv[v];`;
g += parts.map((p, i) => { const a = soundAt(p[0]), b = soundAt(p[1]), wanted = p[1] - p[0]; return `[2:a]atrim=${a}:${b},asetpts=PTS-STARTPTS,atempo=${((b - a) / wanted).toFixed(6)},afade=t=in:d=0.08,afade=t=out:st=${wanted - 0.08}:d=0.08[s${i}];`; }).join("");
g += parts.map((_, i) => `[s${i}]`).join("") + `concat=n=${parts.length}:v=0:a=1,afade=t=in:d=0.4,apad=pad_dur=${card},afade=t=out:st=${total - 0.5}:d=${card - 0.5}[a]`;
fs.writeFileSync(path.join(folder, "graph.txt"), g);
execFileSync(FF, ["-v", "error", "-y", "-i", `${drive}_clas.mp4`, "-i", `${drive}_enh.mp4`, "-i", `${drive}_clas.wav`, "-filter_complex_script", "graph.txt", "-map", "[v]", "-map", "[a]", "-t", String(total + card),
  "-c:v", "hevc_nvenc", "-tag:v", "hvc1", "-preset", "p6", "-rc", "constqp", "-qp", process.argv[6] || "24", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", path.resolve(out)], { cwd: folder, stdio: "inherit" });
console.log(out, (fs.statSync(out).size / 1e6).toFixed(0) + " MB");
