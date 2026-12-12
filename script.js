const $=id=>document.getElementById(id);
const LV={ringan:{passes:1,w:.75,atten:.5},kuat:{passes:1,w:1,atten:.15},maksimal:{passes:2,w:1,atten:.03}};
let level='kuat',job=0,sr=48000,ready=false,demuxed=null,demuxErr='',outUrl=null,prep=null,fileId=0,busy=false,lastN=-1,inUrl=null;
const T0=document.title,B=document.body,RC=326.7,RM=matchMedia('(prefers-reduced-motion:reduce)').matches;
let leftAt=0,wl=null;
function setRing(p){$('ringfg').style.strokeDashoffset=RC*(1-Math.max(0,Math.min(1,p)));$('pct').textContent=Math.round(p*100)+'%'}
function setStep(i){document.querySelectorAll('#steps li').forEach((li,k)=>{li.classList.toggle('done',k<i);li.classList.toggle('on',k===i)})}
function toast(t){const e=$('toast');e.textContent=t;e.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('show'),7000)}
async function wakeOn(){try{if('wakeLock' in navigator&&!wl){wl=await navigator.wakeLock.request('screen');wl.addEventListener('release',()=>{wl=null})}}catch(e){}}
function wakeOff(){try{wl&&wl.release()}catch(e){}wl=null}
const fmtT=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const fmtB=n=>n>=1e6?(n/1e6).toFixed(1)+' MB':Math.round(n/1e3)+' KB';
function setChips(inB,outB){
  const d=$('v').duration,t=[];
  if(T.db!=null)t.push(['Noise di jeda bicara','−'+Math.round(T.db)+' dB',1]);
  if(T.total)t.push(['Waktu proses',fmtS(T.total)]);
  if(d)t.push(['Durasi',fmtT(d)]);
  if(inB&&outB)t.push(['Ukuran',fmtB(inB)+' → '+fmtB(outB)]);
  t.push(['Mode',level[0].toUpperCase()+level.slice(1)]);
  $('chips').innerHTML=t.map(x=>'<div'+(x[2]?' class="hl"':'')+'><small>'+x[0]+'</small><b>'+x[1]+'</b></div>').join('');
}
// seberapa turun noise di bagian sela bicara (20% frame paling pelan pada audio asli)
async function noiseDb(a,b){
  const FS=480,F=Math.floor(Math.min(a.length,b.length)/FS);if(F<50)return null;
  const ea=new Float32Array(F),eb=new Float32Array(F);
  for(let k=0;k<F;k++){let sa=0,sb=0;for(let i=k*FS,e=i+FS;i<e;i++){sa+=a[i]*a[i];sb+=b[i]*b[i]}ea[k]=sa;eb[k]=sb;if((k&8191)===0)await yieldUI()}
  const idx=[];for(let k=0;k<F;k++)if(ea[k]>1e-9)idx.push(k);
  idx.sort((x,y)=>ea[x]-ea[y]);
  const take=idx.slice(0,Math.max(20,Math.floor(idx.length*.2)));
  let so=0,sc=0;for(const k of take){so+=ea[k];sc+=eb[k]}
  return Math.max(0,Math.min(60,10*Math.log10(so/(sc+1e-12))));
}
function confetti(){
  if(RM)return;
  const c=$('confetti'),x=c.getContext('2d');c.width=innerWidth;c.height=innerHeight;
  const cols=['#d9480f','#f59f00','#2f9e44','#4dabf7','#e64980'],P=[];
  for(let i=0;i<70;i++)P.push({x:innerWidth/2,y:innerHeight*.35,vx:(Math.random()-.5)*14,vy:-Math.random()*13-3,r:Math.random()*6+3,c:cols[i%5],a:Math.random()*6});
  let f=0;(function t(){x.clearRect(0,0,c.width,c.height);P.forEach(p=>{p.x+=p.vx;p.y+=p.vy;p.vy+=.35;p.a+=.2;x.fillStyle=p.c;x.save();x.translate(p.x,p.y);x.rotate(p.a);x.fillRect(-p.r,-p.r/2,p.r*2,p.r);x.restore()});if(++f<110)requestAnimationFrame(t);else x.clearRect(0,0,c.width,c.height)})();
}
// gelombang dekoratif di halaman awal: kiri berisik, kanan bersih
(function hero(){
  const c=$('wave');if(!c||RM)return;const x=c.getContext('2d');let t=0,W=0;const H=120,mid=H/2;
  function size(){const d=devicePixelRatio||1;W=c.clientWidth;c.width=W*d;c.height=H*d;x.setTransform(d,0,0,d,0,0)}
  size();addEventListener('resize',size);
  const dots=Array.from({length:46},()=>({x:Math.random(),y:Math.random(),s:Math.random()*1.6+.4,v:Math.random()*.25+.05}));
  function layer(off,amp,al,lw,sp){
    const g=x.createLinearGradient(0,0,W,0);
    g.addColorStop(0,'rgba(150,150,150,'+al*.55+')');g.addColorStop(.45,'rgba(255,179,71,'+al+')');g.addColorStop(1,'rgba(255,90,31,'+al+')');
    x.strokeStyle=g;x.lineWidth=lw;x.lineJoin='round';x.beginPath();
    for(let i=0;i<=W;i+=3){
      const k=i/W,cl=Math.min(1,Math.max(0,(k-.22)/.42));
      const nz=(Math.sin(i*.9+t*9+off)+Math.sin(i*2.3-t*7)*.6+Math.sin(i*5.1+t*13)*.4)*(1-cl);
      const y=mid+Math.sin(i*.034+t*sp+off)*amp*(.3+.7*cl)+nz*amp*.62;
      i?x.lineTo(i,y):x.moveTo(i,y);
    }
    x.stroke();
  }
  (function draw(){
    if(!B.classList.contains('has-file')){
      x.clearRect(0,0,W,H);
      for(const d of dots){const px=((d.x+t*d.v)%1)*W*.5;x.fillStyle='rgba(170,170,170,'+(.5*(1-px/(W*.5)))+')';x.fillRect(px,d.y*H,d.s,d.s)}
      layer(1.7,16,.3,2,1.4);layer(.9,22,.5,2.2,1.7);
      x.shadowColor='rgba(255,122,61,.6)';x.shadowBlur=10;layer(0,28,1,3,2);x.shadowBlur=0;
      t+=.016;
    }
    requestAnimationFrame(draw);
  })();
})();
let lastFile=null,mkey='',stageName='',stageT=0,mono=null,etaBase=null,runningDn=false;
try{indexedDB.deleteDatabase('bersihin')}catch(e){}
// pemberi jeda ke UI tanpa terkena pelambatan timer di tab latar belakang
const yieldUI=(()=>{const c=new MessageChannel();let q=[];c.port1.onmessage=()=>{const f=q;q=[];f.forEach(x=>x())};return()=>new Promise(r=>{q.push(r);c.port2.postMessage(0)})})();
const T={};const fmtS=ms=>{const s=Math.max(1,Math.round(ms/1000));return s>=60?Math.floor(s/60)+' mnt '+(s%60)+' dtk':s+' dtk'};
const st=t=>{$('st').textContent=t},prog=p=>{$('bar').style.width=Math.min(100,p*100)+'%'};
// tahap yang sedang jalan + hitungan detik, supaya kelihatan masih bekerja atau macet
const stage=n=>{stageName=n;stageT=Date.now();st(n+'…');$('stg').textContent=n;$('eta').textContent='';B.classList.add('ind');setStep(0)};
setInterval(()=>{if(stageName){const t=Math.floor((Date.now()-stageT)/1000);st(stageName+'… '+t+' dtk');$('eta').textContent=t+' detik'}},1000);

/* ---------- Latar belakang + pemberitahuan ---------- */
let swReg=null,lockRel=null;
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').then(r=>{swReg=r}).catch(()=>{});
// audio hening yang terus diputar: browser menganggap tab ini "sedang memutar media" jadi tidak dibekukan saat ditinggal
const keep=new Audio();keep.loop=true;
{const y=new Float32Array(16000);for(let i=0;i<y.length;i++)y[i]=(Math.random()-.5)*0.0004;keep.src=URL.createObjectURL(wav(y,8000))}
function bgOn(){
  busy=true;lastN=-1;B.classList.add('is-busy','has-file');B.classList.remove('is-done');wakeOn();
  keep.play().catch(()=>{});
  if(navigator.locks&&!lockRel)navigator.locks.request('bersihin-proses',()=>new Promise(r=>{lockRel=r})).catch(()=>{});
  if('mediaSession' in navigator){
    navigator.mediaSession.metadata=new MediaMetadata({title:'Bersihin',artist:'Memproses video…'});
    navigator.mediaSession.playbackState='playing';
    for(const a of ['play','pause'])try{navigator.mediaSession.setActionHandler(a,()=>keep.play().catch(()=>{}))}catch(e){}
  }
}
function bgOff(){
  busy=false;B.classList.remove('is-busy','ind');wakeOff();keep.pause();document.title=T0;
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
  let eta='';
  if(!etaBase)etaBase={t:Date.now(),p};
  else if(p-etaBase.p>0.02){const s=Math.round((1-p)/((p-etaBase.p)/(Date.now()-etaBase.t))/1000);eta=' · sisa ±'+(s>=60?Math.floor(s/60)+' mnt':s+' dtk')}
  prog(p);st(label+' '+n+'%'+eta);
  B.classList.remove('ind');setRing(p);$('stg').textContent=label;$('eta').textContent=eta.replace(' · ','');setStep(/Menyusun/.test(label)?2:1);document.title=n+'% · Bersihin';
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
document.addEventListener('visibilitychange',()=>{
  syncNt();
  if(!busy)return;
  if(document.hidden)leftAt=Date.now();
  else{wakeOn();if(leftAt&&Date.now()-leftAt>2000)toast('Kamu sempat keluar dari halaman. Tetap di sini sampai selesai ya, supaya proses tidak mengulang dari awal.');leftAt=0}
});
$('ok').onclick=()=>$('modal').classList.remove('show');
$('nw').onclick=()=>{$('f').value='';$('f').click()};
$('del').onclick=async()=>{
  if(!confirm('Hapus video dan hasilnya dari HP ini?'))return;
  await wipe();$('f').value='';
  $('app').style.display='none';dz.style.display='';syncNt();
};
window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue=''}});

/* ---------- Worker paralel: audio dipotong 60 detik, tiap potongan disimpan setelah selesai ---------- */
let pool=[],wid=0;const waits={};
const NW=Math.max(1,Math.min(6,(navigator.hardwareConcurrency||4)-1));
function killPool(){pool.forEach(w=>w.terminate());pool=[];for(const k in waits){waits[k].rej(new Error('dibatalkan'));delete waits[k]}}
function newPool(){
  killPool();
  for(let i=0;i<NW;i++){
    const w=new Worker('worker.js?v=1211a');
    w.onmessage=e=>{const d=e.data,q=waits[d.id];if(!q)return;if(d.t==='p')q.onp&&q.onp(d.p);else{delete waits[d.id];d.t==='err'?q.rej(new Error(d.m)):q.res(d)}};
    w.onerror=e=>{for(const k in waits){waits[k].rej(new Error('Worker gagal: '+(e.message||'tidak diketahui')));delete waits[k]}};
    w.postMessage({cmd:'warm'});
    pool.push(w);
  }
}
function ensurePool(){if(!pool.length)newPool()}
function segCall(w,msg,onp){return new Promise((res,rej)=>{const id=++wid;waits[id]={res,rej,onp};w.postMessage({...msg,id},[msg.buf])})}
async function denoiseAll(passes,tok,onp){
  const n=mono.length;
  // jumlah potongan kelipatan jumlah worker (maks 60 dtk per potongan), minimal 6 dtk
  let k=1;while(n/48000/(NW*k)>60)k++;
  const SEG=Math.max(6*48000,Math.ceil(n/(NW*k)/480)*480),WP=24000,nseg=Math.ceil(n/SEG),clean=new Float32Array(n),vad=new Float32Array(Math.ceil(n/480)+4);
  const part=new Float32Array(nseg),done=new Uint8Array(nseg);let next=0;
  const rep=()=>{let t=0;for(let i=0;i<nseg;i++)t+=done[i]+part[i];onp(t/nseg)};
  async function lane(w){
    for(;;){
      if(tok!==job)return;
      const i=next++;if(i>=nseg)return;
      const start=i*SEG,end=Math.min(n,start+SEG),warm=i?WP:0,a=start-warm,b=Math.min(n,end+WP);
      const r=await segCall(w,{buf:mono.slice(a,b).buffer,passes,warm,len:end-start},p=>{part[i]=p;rep()});
      clean.set(r.clean,start);vad.set(r.vad,start/480);
      part[i]=0;done[i]=1;rep();
    }
  }
  await Promise.all(pool.map(lane));
  return tok===job?{clean,vad}:null;
}

/* ---------- UI ---------- */
const dz=$('dz');
dz.addEventListener('click',()=>{keep.play().then(()=>{setTimeout(()=>{if(!busy)keep.pause()},60000)}).catch(()=>{})});
['dragover','dragenter'].forEach(e=>dz.addEventListener(e,ev=>{ev.preventDefault();dz.classList.add('on')}));
['dragleave','drop'].forEach(e=>dz.addEventListener(e,()=>dz.classList.remove('on')));
dz.addEventListener('drop',ev=>{ev.preventDefault();if(ev.dataTransfer.files[0])load(ev.dataTransfer.files[0])});
dz.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;const r=dz.getBoundingClientRect();dz.style.setProperty('--ry',((e.clientX-r.left)/r.width-.5)*6+'deg');dz.style.setProperty('--rx',-((e.clientY-r.top)/r.height-.5)*6+'deg')});
dz.addEventListener('pointerleave',()=>{dz.style.setProperty('--rx','0deg');dz.style.setProperty('--ry','0deg')});
$('f').onchange=e=>{if(e.target.files[0])load(e.target.files[0])};
document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{
  level=b.dataset.p;$('seg').style.setProperty('--i',['ringan','kuat','maksimal'].indexOf(level));
  document.querySelectorAll('[data-p]').forEach(x=>x.classList.toggle('on',x===b));
  syncNt();
  run();
});

// hentikan proses, lepas video, dan kosongkan semua data tersimpan
async function wipe(){
  job++;fileId++;prep=null;ready=false;mono=null;demuxed=null;lastFile=null;runningDn=false;etaBase=null;
  if(runningDn)killPool();bgOff();stageName='';
  if(outUrl){URL.revokeObjectURL(outUrl);outUrl=null}
  if(inUrl){URL.revokeObjectURL(inUrl);inUrl=null}
  for(const id of ['v','vr','ar']){const e=$(id);e.pause();e.removeAttribute('src');e.load()}
  $('rp').classList.remove('ready');$('rp').querySelector('span').textContent='Hasil';
  $('dl').classList.add('off');$('dl').removeAttribute('href');prog(0);st('');
  B.classList.remove('has-file','is-done','is-busy','ind');$('modal').classList.remove('show');setRing(0);setStep(-1);$('chips').innerHTML='';
}
// video baru otomatis menghapus yang lama (kecuali melanjutkan proses video yang sama)
async function load(f){
  await wipe();
  const fid=++fileId;job++;demuxed=null;ready=false;demuxErr='';
  bgOn();lastFile=f;setRing(0);$('modal').classList.add('show');T.t0=Date.now();
  if(inUrl)URL.revokeObjectURL(inUrl);
  inUrl=URL.createObjectURL(f);$('v').src=inUrl;
  $('app').style.display='block';dz.style.display='none';
  mkey=f.name+'|'+f.size;etaBase=null;ensurePool();
  prep=(async()=>{
    let m,rate;
    stage('Membaca audio');prog(0.02);
    const ac=new (window.AudioContext||window.webkitAudioContext)({sampleRate:48000});
    let buf=await Promise.race([ac.decodeAudioData(await f.arrayBuffer()),new Promise((_,rej)=>setTimeout(()=>rej(new Error('membaca audio terlalu lama (lebih dari 5 menit)')),300000))]);
    ac.close();
    T.dec=Date.now();
    m=new Float32Array(buf.length);rate=buf.sampleRate;
    const inv=1/buf.numberOfChannels;
    for(let c=0;c<buf.numberOfChannels;c++){
      const d=buf.getChannelData(c);
      for(let s0=0;s0<d.length;s0+=2097152){const s1=Math.min(d.length,s0+2097152);for(let i=s0;i<s1;i++)m[i]+=d[i]*inv;await yieldUI()}
    }
    buf=null;
    stage('Membaca struktur video');
    let dm=null,de='';
    try{dm=await Core.demuxFile(f)}catch(e1){try{dm=await Core.demux(await f.arrayBuffer())}catch(e2){de=e2.message||String(e2)}}
    stageName='';
    if(fid!==fileId)return;
    mono=m;sr=rate;demuxed=dm;demuxErr=de;ready=true;T.prep=Date.now();
  })();
  try{await prep}catch(e){stageName='';console.error(e);st('Gagal saat membaca video: '+(e.message||e)+'. Ketuk Video baru lalu coba lagi.');prog(0);finishNotice(false,'Video tidak bisa dibaca.');return}
  if(fid!==fileId)return;
  await run(true);
}

async function run(first){
  if(!prep)return;
  try{await prep}catch(e){return}
  if(!ready)return;
  const id=++job,L=LV[level];
  if(runningDn)newPool();
  bgOn();etaBase=null;T.r0=Date.now();T.db=null;
  $('dl').classList.add('off');$('rp').classList.remove('ready');$('rp').querySelector('span').textContent='Hasil (memproses…)';
  let phase='membersihkan audio';
  try{
    runningDn=true;
    const r=await denoiseAll(L.passes,id,p=>{if(id===job)report(p*.85,'Membersihkan audio')});
    if(!r||id!==job)return;
    T.dn=Date.now();
    phase='menggabung audio';
    let y=await Core.finalize(mono,r.clean,r.vad,sr,L.w,L.atten,r.clean,yieldUI);
    T.db=await noiseDb(mono,y).catch(()=>null);
    let blob,name;
    if(demuxed){
      phase='meng-encode audio';report(.9,'Menyusun MP4');
      const enc=await encodeAudio(y,sr,Math.round(demuxed.delayUs/1e6*sr));
      y=null;T.enc=Date.now();
      if(id!==job)return;
      phase='menyusun MP4';
      blob=await Core.muxStream(demuxed,{codec:enc.codec,ch:1,sr:enc.sr,items:enc.chunks.map(k=>({ts:k.chunk.timestamp,add:m=>m.addAudioChunk(k.chunk,k.meta)}))},p=>{if(id===job)report(.92+.08*p,'Menyusun MP4')});
      name='video-bersih.mp4';T.mux=Date.now();
    }else{
      phase='membuat WAV';blob=wav(y,sr);name='audio-bersih.wav';
    }
    if(outUrl)URL.revokeObjectURL(outUrl);
    outUrl=URL.createObjectURL(blob);
    const isV=!!demuxed;
    $('vr').style.display=isV?'block':'none';$('ar').style.display=isV?'none':'block';
    (isV?$('vr'):$('ar')).src=outUrl;
    $('dl').href=outUrl;$('dl').download=name;$('dl').textContent=isV?'Unduh MP4':'Unduh audio WAV';$('dl').classList.remove('off');
    $('rp').querySelector('span').textContent='Hasil';$('rp').classList.add('ready');
    prog(0);setRing(1);setStep(4);B.classList.add('is-done');
    T.total=Date.now()-(first?T.t0:T.r0);
    $('rp').querySelector('span').textContent='Hasil · '+fmtS(T.total);
    $('took').innerHTML='<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>Diproses dalam <b>'+fmtS(T.total)+'</b></span>';$('donesub').textContent='Selesai dalam '+fmtS(T.total)+'. Gambar dan FPS video tidak diubah.';
    setChips(lastFile&&lastFile.size,blob.size);confetti();if(navigator.vibrate)navigator.vibrate([60,40,60]);
    const pt=[];if(first)pt.push('baca '+fmtS(T.prep-T.t0));pt.push('bersihkan '+fmtS(T.dn-T.r0),'encode '+fmtS(T.enc-T.dn),'susun '+fmtS(T.mux-T.enc));
    const rincian=isV?' ('+pt.join(' · ')+')':'';
    st(isV?'Selesai dalam '+fmtS(Date.now()-(first?T.t0:T.r0))+rincian+'. Video dan FPS sama persis dengan aslinya.':'Video tidak bisa disusun ulang jadi MP4 (alasan: '+(demuxErr||'tidak diketahui')+'), jadi hasilnya audio WAV saja.');
    finishNotice(true,'Video sudah bersih. Ketuk untuk membuka dan mengunduh.');
  }catch(e){
    if(id===job){console.error(e);const m='Gagal saat '+phase+': '+(e.message||e);st(m);prog(0);finishNotice(false,m)}
  }finally{if(id===job)runningDn=false}
}

async function encodeAudio(y,sr,pad){
  if(!window.AudioEncoder)throw new Error('Browser ini tidak mendukung AudioEncoder, pakai Chrome atau Edge terbaru');
  for(const [codec,name] of [['mp4a.40.2','aac'],['opus','opus']]){
    const cfg={codec,sampleRate:sr,numberOfChannels:1,bitrate:codec==='opus'?96000:128000};
    if(!(await AudioEncoder.isConfigSupported(cfg)).supported)continue;
    const chunks=[];let err=null;
    const ae=new AudioEncoder({output:(chunk,meta)=>chunks.push({chunk,meta}),error:e=>{err=e}});
    ae.configure(cfg);
    const total=pad+y.length;
    for(let o=0;o<total;o+=4800){
      const m=Math.min(4800,total-o),data=new Float32Array(m),from=o-pad;
      if(from+m>0){const a=Math.max(0,from);data.set(y.subarray(a,from+m),a-from)}
      const ad=new AudioData({format:'f32-planar',sampleRate:sr,numberOfFrames:m,numberOfChannels:1,timestamp:Math.round(o/sr*1e6),data});
      ae.encode(ad);ad.close();
      if(ae.encodeQueueSize>40)await yieldUI();else if(((o/4800)|0)%30===0)await yieldUI();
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
// panaskan worker selagi kamu memilih video, supaya model AI sudah siap saat dibutuhkan
setTimeout(()=>{try{ensurePool()}catch(e){}},400);
