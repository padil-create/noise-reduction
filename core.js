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
function finalize(orig,clean,vad,sr,w,atten,out){
  const n=orig.length,F=Math.ceil(n/FS),D=20,R=8,dil=new Uint8Array(F),fl=new Uint8Array(F);
  for(let k=0;k<F;k++)fl[k]=(vad[k]||0)>0.3?1:0;
  let last=-1e9;for(let k=0;k<F;k++){if(fl[k])last=k;if(k-last<=D)dil[k]=1}
  last=1e9;for(let k=F-1;k>=0;k--){if(fl[k])last=k;if(last-k<=D)dil[k]=1}
  const cs=new Float64Array(F+1);for(let k=0;k<F;k++)cs[k+1]=cs[k]+(dil[k]?1:atten);
  const y=out||new Float32Array(n);
  for(let k=0;k<F;k++){
    const a=Math.max(0,k-R),b=Math.min(F,k+R+1),g=(cs[b]-cs[a])/(b-a);
    for(let i=k*FS;i<Math.min(n,k*FS+FS);i++)y[i]=(orig[i]*(1-w)+clean[i]*w)*g;
  }
  const w0=2*Math.PI*90/sr,al=Math.sin(w0)/1.414,c=Math.cos(w0),a0=1+al;
  const b0=(1+c)/2/a0,b1=-(1+c)/a0,b2=b0,a1=-2*c/a0,a2=(1-al)/a0;
  let x1=0,x2=0,y1=0,y2=0;
  for(let i=0;i<n;i++){
    const xi=y[i],yo=b0*xi+b1*x1+b2*x2-a1*y1-a2*y2;
    x2=x1;x1=xi;y2=y1;y1=yo;y[i]=Math.max(-1,Math.min(1,yo));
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
    function finish(){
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
    ab.fileStart=0;mp.appendBuffer(ab);mp.flush();
    if(!vt&&!done)return fail('Bukan file MP4/MOV');
    arm(5000);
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

root.Core={denoise,finalize,demux,mux,FS};
})(typeof window!=='undefined'?window:globalThis);
