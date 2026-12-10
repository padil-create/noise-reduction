/* Pemrosesan berat jalan di sini (Web Worker), supaya tidak ikut diperlambat saat tab di latar belakang */
self.window=self;self.NOYIELD=true;
importScripts('rnnoise-bundle.js','core.js');
let mono=null,sr=48000,cache={};
self.onmessage=async e=>{
  const d=e.data;
  if(d.cmd==='init'){mono=new Float32Array(d.buf);sr=d.sr;cache=d.cache||{};postMessage({t:'ready',id:d.id})}
  else if(d.cmd==='run'){
    try{
      if(!cache[d.passes]){
        cache[d.passes]=await Core.denoise(mono,d.passes,p=>postMessage({t:'p',id:d.id,p}));
        // salinan untuk disimpan di HP: kalau halaman ditutup, tahap ini tidak perlu diulang
        const cc=cache[d.passes].clean.slice(),vv=cache[d.passes].vad.slice();
        postMessage({t:'cache',id:d.id,passes:d.passes,clean:cc,vad:vv},[cc.buffer,vv.buffer]);
      }
      const c=cache[d.passes],y=Core.finalize(mono,c.clean,c.vad,sr,d.w,d.atten);
      postMessage({t:'done',id:d.id,y},[y.buffer]);
    }catch(err){postMessage({t:'err',id:d.id,m:String((err&&err.message)||err)})}
  }
};
