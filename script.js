const $=id=>document.getElementById(id);
const LV={ringan:{passes:1,w:.75,atten:.5},kuat:{passes:1,w:1,atten:.15},maksimal:{passes:2,w:1,atten:.03}};
let level='kuat',job=0,sr=48000,ready=false,demuxed=null,demuxErr='',outUrl=null,prep=null,fileId=0,busy=false,lastN=-1;
const T0=document.title;
let lastFile=null,mkey='',stageName='',stageT=0;
const idb=()=>new Promise((res,rej)=>{const r=indexedDB.open('bersihin',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
async function kvSet(k,v){const d=await idb();return new Promise((res,rej)=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=()=>res();t.onerror=()=>rej(t.error)})}
async function kvGet(k){const d=await idb();return new Promise((res,rej)=>{const q=d.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
async function kvClear(){const d=await idb();return new Promise(res=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').clear();t.oncomplete=()=>res();t.onerror=()=>res()})}
const st=t=>{$('st').textContent=t},prog=p=>{$('bar').style.width=Math.min(100,p*100)+'%'};
// tahap yang sedang jalan + hitungan detik, supaya kelihatan masih bekerja atau macet
const stage=n=>{stageName=n;stageT=Date.now();st(n+'…')};
setInterval(()=>{if(stageName)st(stageName+'… '+Math.floor((Date.now()-stageT)/1000)+' dtk')},1000);

/* ---------- Latar belakang + pemberitahuan ---------- */
let swReg=null,lockRel=null;
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').then(r=>{swReg=r}).catch(()=>{});
// audio hening yang terus diputar: browser menganggap tab ini "sedang memutar media" jadi tidak dibekukan saat ditinggal
const keep=new Audio();keep.loop=true;
{const y=new Float32Array(16000);for(let i=0;i<y.length;i++)y[i]=(Math.random()-.5)*0.0004;keep.src=URL.createObjectURL(wav(y,8000))}
function bgOn(){
  busy=true;lastN=-1;
  keep.play().catch(()=>{});
  if(navigator.locks&&!lockRel)navigator.locks.request('bersihin-proses',()=>new Promise(r=>{lockRel=r})).catch(()=>{});
  if('mediaSession' in navigator){
    navigator.mediaSession.metadata=new MediaMetadata({title:'Bersihin',artist:'Memproses video…'});
    navigator.mediaSession.playbackState='playing';
    for(const a of ['play','pause'])try{navigator.mediaSession.setActionHandler(a,()=>keep.play().catch(()=>{}))}catch(e){}
  }
}
function bgOff(){
  busy=false;keep.pause();document.title=T0;
  if(lockRel){lockRel();lockRel=null}
  if('mediaSession' in navigator){navigator.mediaSession.playbackState='none';navigator.mediaSession.metadata=null}
}
async function notify(title,body,tag,o={}){
  try{
    if(!('Notification' in window)||Notification.permission!=='granted')return;
    const reg=swReg||await navigator.serviceWorker.ready;
    await reg.showNotification(title,{body,tag,icon:'icon-192.png',badge:'icon-192.png',...o});
  }catch(e){}
}
async function closeNotif(tag){try{const r=swReg||await navigator.serviceWorker.ready;(await r.getNotifications({tag})).forEach(n=>n.close())}catch(e){}}
function report(p,label){
  stageName='';
  const n=Math.round(p*100);
  prog(p);st(label+' '+n+'%');document.title=n+'% · Bersihin';
  const k=Math.floor(p*10);
  if(k!==lastN){
    lastN=k;
    if('mediaSession' in navigator&&navigator.mediaSession.metadata)navigator.mediaSession.metadata=new MediaMetadata({title:'Bersihin',artist:label+' '+n+'%'});
    if(document.hidden)notify('Bersihin: '+label,n+'% selesai','bersihin-proses',{silent:true});
  }
}
function finishNotice(ok,msg){
  bgOff();closeNotif('bersihin-proses');
  if(document.hidden)notify(ok?'Bersihin selesai ✓':'Bersihin gagal',msg,'bersihin-selesai',{vibrate:[200,100,200],requireInteraction:ok});
}
const nt=$('nt');
function syncNt(){
  const p='Notification' in window?Notification.permission:'unsupported';
  nt.style.display=(p==='default'||p==='denied')?'block':'none';
  nt.disabled=p==='denied';
  nt.textContent=p==='denied'?'🔕 Pemberitahuan diblokir. Izinkan lewat Setelan situs di browser.':'🔔 Ketuk di sini untuk mengaktifkan pemberitahuan saat selesai';
}
nt.onclick=()=>Notification.requestPermission().then(syncNt);syncNt();
document.addEventListener('visibilitychange',syncNt);
$('nw').onclick=()=>kvClear().then(()=>location.reload());
window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue=''}});

/* ---------- Worker ---------- */
let worker=null,wid=0;const waits={};
function getWorker(){
  if(worker)return worker;
  worker=new Worker('worker.js');
  worker.onmessage=e=>{
    const d=e.data,w=waits[d.id];if(!w)return;
    if(d.t==='p')w.onp&&w.onp(d.p);
    else if(d.t==='cache')w.oncache&&w.oncache(d);
    else{delete waits[d.id];d.t==='err'?w.rej(new Error(d.m)):w.res(d)}
  };
  worker.onerror=e=>{for(const k in waits){waits[k].rej(new Error('Worker gagal: '+(e.message||'tidak diketahui')));delete waits[k]}};
  return worker;
}
function wcall(msg,onp,transfer,oncache){return new Promise((res,rej)=>{const id=++wid;waits[id]={res,rej,onp,oncache};getWorker().postMessage({...msg,id},transfer||[])})}

/* ---------- UI ---------- */
const dz=$('dz');
dz.addEventListener('click',()=>{keep.play().then(()=>{setTimeout(()=>{if(!busy)keep.pause()},60000)}).catch(()=>{})});
['dragover','dragenter'].forEach(e=>dz.addEventListener(e,ev=>{ev.preventDefault();dz.classList.add('on')}));
['dragleave','drop'].forEach(e=>dz.addEventListener(e,()=>dz.classList.remove('on')));
dz.addEventListener('drop',ev=>{ev.preventDefault();if(ev.dataTransfer.files[0])load(ev.dataTransfer.files[0])});
$('f').onchange=e=>{if(e.target.files[0])load(e.target.files[0])};
document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{
  level=b.dataset.p;
  document.querySelectorAll('[data-p]').forEach(x=>x.classList.toggle('on',x===b));
  syncNt();
  if(!prep&&lastFile)load(lastFile);else run();
});

async function load(f){
  const fid=++fileId;job++;demuxed=null;ready=false;demuxErr='';
  bgOn();lastFile=f;
  kvSet('input',{blob:f,name:f.name,level}).then(()=>kvSet('output',null)).then(()=>kvSet('state','processing')).catch(()=>{});
  $('v').src=URL.createObjectURL(f);
  $('app').style.display='block';dz.style.display='none';
  mkey=f.name+'|'+f.size;
  prep=(async()=>{
    let m,rate;
    const saved=await kvGet('mono').catch(()=>null);
    if(saved&&saved.key===mkey&&saved.buf){m=saved.buf;rate=saved.sr;stage('Memuat audio yang sudah dibaca')}
    else{
      stage('Membaca audio');prog(0.02);
      const ac=new (window.AudioContext||window.webkitAudioContext)({sampleRate:48000});
      const buf=await Promise.race([ac.decodeAudioData(await f.arrayBuffer()),new Promise((_,rej)=>setTimeout(()=>rej(new Error('membaca audio terlalu lama (lebih dari 2 menit)')),120000))]);
      ac.close();
      m=new Float32Array(buf.length);rate=buf.sampleRate;
      for(let c=0;c<buf.numberOfChannels;c++){const d=buf.getChannelData(c);for(let i=0;i<d.length;i++)m[i]+=d[i]/buf.numberOfChannels}
      await kvSet('mono',{key:mkey,buf:m,sr:rate}).catch(()=>{});
      kvSet('dn1',null).catch(()=>{});kvSet('dn2',null).catch(()=>{});
    }
    stage('Membaca struktur video');
    let dm=null,de='';
    try{dm=await Core.demux(await f.arrayBuffer())}catch(e){de=e.message||String(e)}
    if(fid!==fileId)return;
    const cache={},tr=[];
    for(const p of [1,2]){const x=await kvGet('dn'+p).catch(()=>null);if(x&&x.key===mkey&&x.clean){cache[p]={clean:x.clean,vad:x.vad};tr.push(x.clean.buffer,x.vad.buffer)}}
    stage('Menyiapkan');
    await wcall({cmd:'init',buf:m.buffer,sr:rate,cache},null,[m.buffer,...tr]);
    stageName='';
    if(fid!==fileId)return;
    sr=rate;demuxed=dm;demuxErr=de;ready=true;
  })();
  try{await prep}catch(e){stageName='';st('Gagal: '+(e.message||e)+'. Ketuk Video baru lalu coba lagi.');prog(0);finishNotice(false,'Video tidak bisa dibaca.');return}
  if(fid!==fileId)return;
  await run();
}

async function run(){
  if(!prep)return;
  try{await prep}catch(e){return}
  if(!ready)return;
  const id=++job,L=LV[level];
  bgOn();
  $('dl').classList.add('off');$('rp').classList.remove('ready');$('rp').querySelector('span').textContent='Hasil (memproses…)';
  try{
    const r=await wcall({cmd:'run',passes:L.passes,w:L.w,atten:L.atten},p=>{if(id===job)report(p*.85,'Membersihkan audio')},null,d=>kvSet('dn'+d.passes,{key:mkey,clean:d.clean,vad:d.vad}).catch(()=>{}));
    if(id!==job)return;
    let y=r.y,blob,name;
    if(demuxed){
      const pad=Math.round(demuxed.delayUs/1e6*sr);
      if(pad){const z=new Float32Array(pad+y.length);z.set(y,pad);y=z}
      report(.9,'Menyusun MP4');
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
    kvSet('output',{blob,name,isV}).then(()=>kvSet('state','done')).then(()=>kvSet('tries',0)).catch(()=>{});
    finishNotice(true,'Video sudah bersih. Ketuk untuk membuka dan mengunduh.');
  }catch(e){if(id===job){st('Gagal: '+(e.message||e));prog(0);finishNotice(false,String(e.message||e))}}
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

/* ---------- Pulihkan kalau halaman sempat ditutup sistem ---------- */
function showRestored(file,out,msg){
  lastFile=file;$('v').src=URL.createObjectURL(file);
  $('app').style.display='block';dz.style.display='none';
  if(out){
    outUrl=URL.createObjectURL(out.blob);
    $('vr').style.display=out.isV?'block':'none';$('ar').style.display=out.isV?'none':'block';
    (out.isV?$('vr'):$('ar')).src=outUrl;
    $('dl').href=outUrl;$('dl').download=out.name;$('dl').textContent=out.isV?'Unduh MP4':'Unduh audio WAV';$('dl').classList.remove('off');
    $('rp').querySelector('span').textContent='Hasil';$('rp').classList.add('ready');
  }
  st(msg);
}
(async()=>{
  try{
    const inp=await kvGet('input'),state=await kvGet('state');
    if(!inp||!inp.blob)return;
    if(inp.level&&LV[inp.level]){level=inp.level;document.querySelectorAll('[data-p]').forEach(x=>x.classList.toggle('on',x.dataset.p===level))}
    const file=new File([inp.blob],inp.name||'video',{type:inp.blob.type});
    if(state==='done'){
      const out=await kvGet('output');
      if(out&&out.blob)return showRestored(file,out,'Hasil terakhir dipulihkan. Ketuk "Video baru" untuk mulai dari awal.');
    }
    if(state==='processing'){
      const tries=(await kvGet('tries'))||0;
      if(tries>=3){await kvSet('tries',0);return showRestored(file,null,'Proses sebelumnya terhenti tiga kali (kemungkinan memori HP penuh). Pilih kekuatan untuk mencoba lagi.')}
      await kvSet('tries',tries+1);
      st('Halaman sempat ditutup sistem, melanjutkan dari tahap terakhir…');
      load(file);
    }
  }catch(e){}
})();
