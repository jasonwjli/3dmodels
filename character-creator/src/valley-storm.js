export function createValleyStorm(random){
  let untilStrike=null, untilThunder=0, pulse=1;
  return (dt,active)=>{
    if(!active){untilStrike=null;untilThunder=0;pulse=1;return {flash:0,thunder:false};}
    untilStrike??=2+random()*6;
    untilStrike-=dt;
    let thunder=untilThunder>0&&dt>=untilThunder;
    untilThunder=Math.max(0,untilThunder-dt);
    pulse+=dt;
    if(untilStrike<=0){
      pulse=0;
      untilThunder=1.4+random()*4;
      untilStrike=13+random()*19;
      thunder=false;
    }
    const flash=pulse<.05?.67:pulse<.19?0:pulse<.29?.55*(1-(pulse-.19)/.1):0;
    return {flash,thunder};
  };
}

export function createWeatherSound(){
  let context, noise, ambient, ambienceFilter, enabled=false;
  const strikes=new Set();
  function stopThunder(){
    for(const source of strikes)source.stop();
    strikes.clear();
  }
  return {
    async enable(){
      const Audio=globalThis.AudioContext??globalThis.webkitAudioContext;
      if(!Audio)return false;
      if(!context){
        context=new Audio();
        noise=context.createBuffer(1,context.sampleRate*4,context.sampleRate);
        const samples=noise.getChannelData(0);
        for(let i=0;i<samples.length;i++)samples[i]=2*Math.random()-1;
        const source=context.createBufferSource();
        source.buffer=noise;
        source.loop=true;
        ambienceFilter=context.createBiquadFilter();
        ambienceFilter.type='lowpass';
        ambient=context.createGain();
        ambient.gain.value=0;
        source.connect(ambienceFilter).connect(ambient).connect(context.destination);
        source.start();
      }
      await context.resume();
      enabled=context.state==='running';
      return enabled;
    },
    disable(){
      enabled=false;
      if(context)ambient.gain.setTargetAtTime(0,context.currentTime,.055);
      stopThunder();
    },
    update(climate,active){
      if(!context||!enabled)return;
      const volume=active?Math.min(.17,climate.wind*.0016+(climate.rain?.045+climate.precipitation*.004:0)):0;
      ambient.gain.setTargetAtTime(volume,context.currentTime,.2);
      ambienceFilter.frequency.setTargetAtTime(climate.rain?1550:360,context.currentTime,.2);
      if(!active||!climate.storm)stopThunder();
    },
    thunder(){
      if(!enabled)return;
      const source=context.createBufferSource(), filter=context.createBiquadFilter(), gain=context.createGain();
      const now=context.currentTime;
      source.buffer=noise;
      filter.type='lowpass';
      filter.frequency.setValueAtTime(245,now);
      filter.frequency.exponentialRampToValueAtTime(62,now+3.9);
      gain.gain.setValueAtTime(.02,now);
      gain.gain.linearRampToValueAtTime(.62,now+.11);
      gain.gain.exponentialRampToValueAtTime(.026,now+1.45);
      gain.gain.exponentialRampToValueAtTime(.001,now+3.9);
      source.connect(filter).connect(gain).connect(context.destination);
      strikes.add(source);
      source.onended=()=>strikes.delete(source);
      source.start();
    },
  };
}
