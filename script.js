const $=id=>document.getElementById(id);
const LV={ringan:{passes:1,w:.75,atten:.5},kuat:{passes:1,w:1,atten:.15},maksimal:{passes:2,w:1,atten:.03}};
let level='kuat',job=0,mono=null,sr=48000,demuxed=null,demuxErr='',cache={},outUrl=null;
const st=t=>{$('st').textContent=t},prog=p=>{$('bar').style.width=Math.min(100,p*100)+'%'};

const dz=$('dz');
['dragover','dragenter'].forEach(e=>dz.addEventListener(e,ev=>{ev.preventDefault();dz.classList.add('on')}));
['dragleave','drop'].forEach(e=>dz.addEventListener(e,()=>dz.classList.remove('on')));
dz.addEventListener('drop',ev=>{ev.preventDefault();if(ev.dataTransfer.files[0])load(ev.dataTransfer.files[0])});
$('f').onchange=e=>{if(e.target.files[0])load(e.target.files[0])};
document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{
  level=b.dataset.p;
  document.querySelectorAll('[data-p]').forEach(x=>x.classList.toggle('on',x===b));
  run();
});

let prep=null,fileId=0;
async function load(f){
  const fid=++fileId;job++;cache={};demuxed=null;mono=null;demuxErr='';
  $('v').src=URL.createObjectURL(f);
  $('app').style.display='block';dz.style.display='none';
  // Semua persiapan (baca audio + baca struktur video) selesai dulu sebelum hasil dibuat
  prep=(async()=>{
    st('Membaca audio…');prog(0.02);
    const ac=new (window.AudioContext||window.webkitAudioContext)({sampleRate:48000});
    const buf=await ac.decodeAudioData(await f.arrayBuffer());ac.close();
    const m=new Float32Array(buf.length);
    for(let c=0;c<buf.numberOfChannels;c++){const d=buf.getChannelData(c);for(let i=0;i<d.length;i++)m[i]+=d[i]/buf.numberOfChannels}
    st('Membaca struktur video…');
    let dm=null,de='';
    try{dm=await Core.demux(await f.arrayBuffer())}catch(e){de=e.message||String(e)}
    if(fid!==fileId)return;
    sr=buf.sampleRate;demuxed=dm;demuxErr=de;mono=m;
  })();
  try{await prep}catch(e){st('Gagal membaca video: '+(e.message||e)+'. Coba file MP4/MOV.');prog(0);return}
  if(fid!==fileId)return;
  await run();
}

async function run(){
  if(!prep)return;
  try{await prep}catch(e){return}
  if(!mono)return;
  const id=++job,L=LV[level];
  $('dl').classList.add('off');$('rp').classList.remove('ready');$('rp').querySelector('span').textContent='Hasil (memproses…)';
  try{
    if(!cache[L.passes]){
      const r=await Core.denoise(mono,L.passes,p=>{if(id===job){prog(p*.85);st('Membersihkan audio… '+Math.round(p*100)+'%')}});
      if(id!==job)return;cache[L.passes]=r;
    }
    const c=cache[L.passes];
    let y=Core.finalize(mono,c.clean,c.vad,sr,L.w,L.atten),blob,name;
    if(demuxed){
      const pad=Math.round(demuxed.delayUs/1e6*sr);
      if(pad){const z=new Float32Array(pad+y.length);z.set(y,pad);y=z}
      st('Menyusun MP4…');prog(.9);
      const enc=await encodeAudio(y,sr);
      if(id!==job)return;
      const out=Core.mux(demuxed,{codec:enc.codec,ch:1,sr:enc.sr},m=>enc.chunks.forEach(k=>m.addAudioChunk(k.chunk,k.meta)));
      blob=new Blob([out],{type:'video/mp4'});name='video-bersih.mp4';
    }else{
      blob=wav(y,sr);name='audio-bersih.wav';
    }
    if(outUrl)URL.revokeObjectURL(outUrl);
    outUrl=URL.createObjectURL(blob);
    const isV=!!demuxed;
    $('vr').style.display=isV?'block':'none';$('ar').style.display=isV?'none':'block';
    (isV?$('vr'):$('ar')).src=outUrl;
    $('dl').href=outUrl;$('dl').download=name;$('dl').textContent=isV?'Unduh MP4':'Unduh audio WAV';$('dl').classList.remove('off');
    $('rp').querySelector('span').textContent='Hasil';$('rp').classList.add('ready');
    prog(0);
    st(isV?'Selesai. Video dan FPS sama persis dengan aslinya, hanya suaranya diganti.':'Video tidak bisa disusun ulang jadi MP4 (alasan: '+(demuxErr||'tidak diketahui')+'), jadi hasilnya audio WAV saja.');
  }catch(e){st('Gagal: '+(e.message||e));prog(0)}
}

async function encodeAudio(y,sr){
  if(!window.AudioEncoder)throw new Error('Browser ini tidak mendukung AudioEncoder, pakai Chrome atau Edge terbaru');
  for(const [codec,name] of [['mp4a.40.2','aac'],['opus','opus']]){
    const cfg={codec,sampleRate:sr,numberOfChannels:1,bitrate:codec==='opus'?96000:128000};
    if(!(await AudioEncoder.isConfigSupported(cfg)).supported)continue;
    const chunks=[];let err=null;
    const ae=new AudioEncoder({output:(chunk,meta)=>chunks.push({chunk,meta}),error:e=>{err=e}});
    ae.configure(cfg);
    for(let o=0;o<y.length;o+=4800){
      const m=Math.min(4800,y.length-o);
      const ad=new AudioData({format:'f32-planar',sampleRate:sr,numberOfFrames:m,numberOfChannels:1,timestamp:Math.round(o/sr*1e6),data:y.slice(o,o+m)});
      ae.encode(ad);ad.close();
      if(ae.encodeQueueSize>40)await new Promise(r=>setTimeout(r,4));
      if(err)throw err;
    }
    await ae.flush();ae.close();
    if(err)throw err;
    return {codec:name,sr,chunks};
  }
  throw new Error('Browser ini tidak punya encoder AAC maupun Opus');
}

function wav(y,sr){
  const b=new ArrayBuffer(44+y.length*2),d=new DataView(b),w=(o,s)=>[...s].forEach((c,i)=>d.setUint8(o+i,c.charCodeAt(0)));
  w(0,'RIFF');d.setUint32(4,36+y.length*2,true);w(8,'WAVEfmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);
  d.setUint32(24,sr,true);d.setUint32(28,sr*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);w(36,'data');d.setUint32(40,y.length*2,true);
  for(let i=0;i<y.length;i++)d.setInt16(44+i*2,Math.max(-1,Math.min(1,y[i]))*32767,true);
  return new Blob([b],{type:'audio/wav'});
}
