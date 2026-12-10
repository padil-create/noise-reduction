/* Inti pemrosesan: peredam noise (RNNoise), gate suara, demux/mux MP4. Dipakai script.js */
(function(root){
const FS=480;

// 1) RNNoise: model neural untuk memisahkan suara bicara dari noise (angin, motor, alam, dll)
async function denoise(x,passes,prog){
  const rn=root.__rn||(root.__rn=await root.RnnoiseLib.load());
  const n=x.length,F=Math.ceil(n/FS)+2,vad=new Float32Array(F);
  let cur=x;
  for(let ps=0;ps<passes;ps++){
    const st=rn.createDenoiseState(),out=new Float32Array(n),fr=new Float32Array(FS);
    for(let k=0;k<F;k++){
      for(let i=0;i<FS;i++){const t=k*FS+i;fr[i]=t<n?cur[t]*32768:0}
      const p=st.processFrame(fr);
      if(ps===0)vad[k]=p;
      // keluaran RNNoise tertunda 2 frame (diukur lewat tes korelasi)
      if(k>1)for(let i=0;i<FS;i++){const t=(k-2)*FS+i;if(t<n)out[t]=fr[i]/32768}
      if(k%500===0){prog((ps+k/F)/passes);if(!root.NOYIELD)await new Promise(r=>setTimeout(r))}
    }
    st.destroy();cur=out;
  }
  return {clean:cur,vad};
}

// 2) Campur, gate di sela bicara (halus, ada hangover), high-pass 90 Hz
async function finalize(orig,clean,vad,sr,w,atten,out,yf){
  const n=orig.length,F=Math.ceil(n/FS),D=20,R=8,dil=new Uint8Array(F),fl=new Uint8Array(F);
  for(let k=0;k<F;k++)fl[k]=(vad[k]||0)>0.3?1:0;
  let last=-1e9;for(let k=0;k<F;k++){if(fl[k])last=k;if(k-last<=D)dil[k]=1}
  last=1e9;for(let k=F-1;k>=0;k--){if(fl[k])last=k;if(last-k<=D)dil[k]=1}
  const cs=new Float64Array(F+1);for(let k=0;k<F;k++)cs[k+1]=cs[k]+(dil[k]?1:atten);
  const y=out||new Float32Array(n);
  for(let k=0;k<F;k++){
    if(yf&&(k&2047)===0)await yf();
    const a=Math.max(0,k-R),b=Math.min(F,k+R+1),g=(cs[b]-cs[a])/(b-a);
    for(let i=k*FS;i<Math.min(n,k*FS+FS);i++)y[i]=(orig[i]*(1-w)+clean[i]*w)*g;
  }
  const w0=2*Math.PI*90/sr,al=Math.sin(w0)/1.414,c=Math.cos(w0),a0=1+al;
  const b0=(1+c)/2/a0,b1=-(1+c)/a0,b2=b0,a1=-2*c/a0,a2=(1-al)/a0;
  let x1=0,x2=0,y1=0,y2=0;
  for(let s0=0;s0<n;s0+=1048576){
    const s1=Math.min(n,s0+1048576);
    for(let i=s0;i<s1;i++){
      const xi=y[i],yo=b0*xi+b1*x1+b2*x2-a1*y1-a2*y2;
      x2=x1;x1=xi;y2=y1;y1=yo;y[i]=Math.max(-1,Math.min(1,yo));
    }
    if(yf)await yf();
  }
  return y;
}

// 3) Baca video MP4/MOV tanpa decode ulang (frame, FPS, resolusi tetap sama)
function demux(ab){
  return new Promise((resolve,reject)=>{
    const mp=root.MP4Box.createFile(),samples=[];let vt=null,done=false,timer=null;
    const fail=m=>{if(done)return;done=true;clearTimeout(timer);reject(new Error(m))};
    const ok=()=>{if(done)return;done=true;clearTimeout(timer);try{resolve(finish())}catch(e){reject(e)}};
    // Kalau tidak ada data baru beberapa detik: sukses jika frame lengkap, kalau tidak lapor jelas
    const arm=ms=>{clearTimeout(timer);timer=setTimeout(()=>{
      if(done)return;
      if(vt&&samples.length>=vt.nb_samples)ok();
      else fail(vt?'frame terbaca '+samples.length+' dari '+vt.nb_samples:'struktur MP4 tidak dikenali');
    },ms)};
    mp.onError=e=>fail('MP4 tidak terbaca: '+e);
    mp.onReady=info=>{
      vt=info.videoTracks[0];
      if(!vt)return fail('Tidak ada track video');
      mp.setExtractionOptions(vt.id,null,{nbSamples:1000});mp.start();
    };
    mp.onSamples=(id,u,ss)=>{
      for(const s of ss)samples.push({data:s.data,cts:s.cts,dts:s.dts,dur:s.duration,key:s.is_sync});
      if(vt&&samples.length>=vt.nb_samples)ok();else arm(3000);
    };
    const finish=()=>buildInfo(mp,vt,samples);
    ab.fileStart=0;mp.appendBuffer(ab);mp.flush();
    if(!vt&&!done)return fail('Bukan file MP4/MOV');
    arm(5000);
  });
}

function buildInfo(mp,vt,samples){
  const trak=mp.getTrackById(vt.id),e=trak.mdia.minf.stbl.stsd.entries[0];
  const box=e.avcC||e.hvcC||e.vpcC||e.av1C;
  let desc;
  if(box){const DS=root.DataStream||root.MP4Box.DataStream,ds=new DS(undefined,0,DS.BIG_ENDIAN);box.write(ds);desc=new Uint8Array(ds.buffer,8)}
  const t=e.type,codec=/^avc/.test(t)?'avc':/^(hvc|hev)/.test(t)?'hevc':t==='vp09'?'vp9':t==='av01'?'av1':null;
  if(!codec)throw new Error('Codec video '+t+' belum didukung');
  const m=trak.tkhd.matrix,rot=((Math.round(Math.atan2(m[1],m[0])*180/Math.PI)%360)+360)%360;
  const d0=samples[0].dts,mc=samples.reduce((a,s)=>Math.min(a,s.cts),Infinity);
  return {codec,codecStr:vt.codec,desc,w:vt.video.width,h:vt.video.height,rot,ts:vt.timescale,samples,delayUs:Math.round((mc-d0)/vt.timescale*1e6)};
}

// 3b) Baca video tanpa memuat seluruh file ke RAM: cuma bagian "moov" (daftar frame) yang dibaca,
// isi frame diambil bertahap dari file saat disusun.
async function demuxFile(file){
  const rd=async(a,b)=>new Uint8Array(await file.slice(a,Math.min(b,file.size)).arrayBuffer());
  let pos=0,mo=-1,ms=0,fo=-1,fs_=0;
  while(pos<file.size){
    const h=await rd(pos,pos+16);if(h.length<8)break;
    const dv=new DataView(h.buffer,h.byteOffset,h.byteLength);
    let size=dv.getUint32(0);const type=String.fromCharCode(h[4],h[5],h[6],h[7]);
    if(size===1)size=Number(dv.getBigUint64(8));else if(size===0)size=file.size-pos;
    if(size<8)break;
    if(type==='ftyp'){fo=pos;fs_=size}
    if(type==='moov'){mo=pos;ms=size;break}
    pos+=size;
  }
  if(mo<0)throw new Error('bagian moov tidak ditemukan');
  if(fo<0)throw new Error('bagian ftyp tidak ditemukan');
  // mp4box butuh ftyp + moov; isi frame (mdat) tidak dimuat
  const mb=await new Blob([file.slice(fo,fo+fs_),file.slice(mo,mo+ms)]).arrayBuffer();
  return new Promise((resolve,reject)=>{
    const mp=root.MP4Box.createFile();let vt=null,fin=false;
    mp.onError=e=>{if(!fin){fin=true;reject(new Error('MP4 tidak terbaca: '+e))}};
    mp.onReady=info=>{
      fin=true;vt=info.videoTracks[0];
      if(!vt)return reject(new Error('Tidak ada track video'));
      const tr=mp.getTrackById(vt.id);
      if(!tr.samples||!tr.samples.length)return reject(new Error('MP4 fragmented, memakai cara lain'));
      try{
        const ss=tr.samples.map(s=>({off:s.offset,size:s.size,cts:s.cts,dts:s.dts,dur:s.duration,key:s.is_sync}));
        const v=buildInfo(mp,vt,ss);v.file=file;resolve(v);
      }catch(e){reject(e)}
    };
    mb.fileStart=0;mp.appendBuffer(mb);mp.flush();
    if(!fin)reject(new Error('moov tidak lengkap'));
  });
}

// 4) Susun MP4 baru: video asli apa adanya + audio baru
function mux(v,audio,addAudio){
  const M=root.Mp4Muxer;
  const d0=v.samples[0].dts,us=x=>Math.round(x/v.ts*1e6);
  const muxer=new M.Muxer({target:new M.ArrayBufferTarget(),fastStart:'in-memory',
    video:{codec:v.codec,width:v.w,height:v.h,rotation:v.rot},
    ...(audio?{audio:{codec:audio.codec,numberOfChannels:audio.ch,sampleRate:audio.sr}}:{})});
  let first=true;
  for(const s of v.samples){
    const dtsUs=us(s.dts-d0),cto=us(s.cts-s.dts);
    muxer.addVideoChunkRaw(s.data,s.key?'key':'delta',dtsUs+cto,us(s.dur),
      first?{decoderConfig:{codec:v.codecStr,description:v.desc}}:undefined,cto);
    first=false;
  }
  if(audio)addAudio(muxer);
  muxer.finalize();
  return muxer.target.buffer;
}

class BlobSink{
  constructor(){this.segs=[]}
  write(data,pos){
    const buf=data.length<1048576?data.slice():data,end=pos+buf.length,out=[];
    for(const s of this.segs){
      const se=s.pos+s.buf.length;
      if(se<=pos||s.pos>=end){out.push(s);continue}
      if(s.pos<pos)out.push({pos:s.pos,buf:s.buf.subarray(0,pos-s.pos)});
      if(se>end)out.push({pos:end,buf:s.buf.subarray(end-s.pos)});
    }
    out.push({pos,buf});out.sort((a,b)=>a.pos-b.pos);this.segs=out;
  }
  // bagian yang sengaja dikosongkan muxer (tempat moov di depan file) diisi nol, seperti file yang di-seek
  blob(type){
    const parts=[];let end=0;
    for(const s of this.segs){if(s.pos>end)parts.push(new Uint8Array(s.pos-end));parts.push(s.buf);end=s.pos+s.buf.length}
    return new Blob(parts,{type});
  }
}

// audio: {codec,ch,sr,items:[{ts,add:(muxer)=>void}]} diurutkan menurut ts (mikrodetik)
async function muxStream(v,audio,onProg){
  const M=root.Mp4Muxer,sink=new BlobSink(),S=v.samples,BATCH=8*1024*1024;
  const us=x=>Math.round(x/v.ts*1e6),d0=S[0].dts;
  const muxer=new M.Muxer({
    target:new M.StreamTarget({onData:(d,p)=>sink.write(d,p),chunked:true,chunkSize:1<<24}),
    fastStart:{expectedVideoChunks:S.length,expectedAudioChunks:audio?audio.items.length:0},
    video:{codec:v.codec,width:v.w,height:v.h,rotation:v.rot},
    ...(audio?{audio:{codec:audio.codec,numberOfChannels:audio.ch,sampleRate:audio.sr}}:{})});
  let ai=0,first=true,i=0;
  while(i<S.length){
    let j=i+1,loaded=null;
    if(S[i].data===undefined){
      let end=S[i].off+S[i].size;
      while(j<S.length&&S[j].off>=S[j-1].off&&S[j].off+S[j].size-S[i].off<=BATCH){end=Math.max(end,S[j].off+S[j].size);j++}
      loaded=new Uint8Array(await v.file.slice(S[i].off,end).arrayBuffer());
    }
    for(let k=i;k<j;k++){
      const s=S[k],dtsUs=us(s.dts-d0),cto=us(s.cts-s.dts),t=dtsUs+cto;
      // sisipkan audio yang waktunya sudah lewat supaya isi file berselang-seling (nyaman diputar)
      while(audio&&ai<audio.items.length&&audio.items[ai].ts<=t){audio.items[ai].add(muxer);ai++}
      const data=loaded?loaded.subarray(s.off-S[i].off,s.off-S[i].off+s.size):s.data;
      muxer.addVideoChunkRaw(data,s.key?'key':'delta',t,us(s.dur),first?{decoderConfig:{codec:v.codecStr,description:v.desc}}:undefined,cto);
      first=false;
    }
    i=j;onProg&&onProg(i/S.length);
  }
  while(audio&&ai<audio.items.length){audio.items[ai].add(muxer);ai++}
  muxer.finalize();
  return sink.blob('video/mp4');
}

root.Core={denoise,finalize,demux,demuxFile,mux,muxStream,FS};
})(typeof window!=='undefined'?window:globalThis);
