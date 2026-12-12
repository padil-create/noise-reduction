/* Memproses satu potongan audio (sekitar 60 detik). Beberapa worker jalan paralel. */
self.window=self;self.NOYIELD=true;
importScripts('rnnoise-bundle.js?v=1211a','core.js?v=1211a');
const FS=480;
self.onmessage=async e=>{
  const d=e.data;
  try{
    if(d.cmd==='warm'){self.__rn||(self.__rn=await self.RnnoiseLib.load());return}
    const r=await Core.denoise(new Float32Array(d.buf),d.passes,p=>postMessage({t:'p',id:d.id,p}));
    // buang bagian pemanasan di awal dan konteks tambahan di akhir
    const f0=Math.round(d.warm/FS),nf=Math.ceil(d.len/FS);
    const clean=r.clean.slice(d.warm,d.warm+d.len),vad=r.vad.slice(f0,f0+nf);
    postMessage({t:'done',id:d.id,clean,vad},[clean.buffer,vad.buffer]);
  }catch(err){postMessage({t:'err',id:d.id,m:String((err&&err.message)||err)})}
};
