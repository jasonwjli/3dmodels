export const nearResidentDistance=45;
export const farResidentDistance=60;
export const residentReleaseDelay=15000;

export function collectMaterials(value,output){
  if(Array.isArray(value)){
    for(const material of value)collectMaterials(material,output);
  }else if(value?.isMaterial&&typeof value.dispose==='function')output.add(value);
}

export function residentDetail(distance,focused,detailed){
  return focused||distance<(detailed?farResidentDistance:nearResidentDistance);
}

export function createModelPool(load,dispose){
  const files=new Map();
  function retire(key,entry){
    if(entry.count||!entry.settled)return;
    if(files.get(key)===entry)files.delete(key);
    if(entry.data)dispose(entry.data);
  }
  return {
    get size(){return files.size;},
    acquire(key){
      let entry=files.get(key);
      if(!entry){
        entry={count:0,settled:false};
        const owned=entry;
        entry.ready=Promise.resolve().then(()=>load(key)).then(data=>{
          owned.data=data;
          owned.settled=true;
          retire(key,owned);
          return data;
        },error=>{
          owned.settled=true;
          if(files.get(key)===owned)files.delete(key);
          throw error;
        });
        files.set(key,entry);
      }
      entry.count++;
      let released=false;
      return {ready:entry.ready,release(){
        if(released)return;
        released=true;
        entry.count--;
        retire(key,entry);
      }};
    },
  };
}

export function adaptiveResolution(deviceRatio,mobile){
  const high=Math.min(deviceRatio,mobile?1.25:1.5), low=Math.min(high,1);
  let ratio=high, count=0, total=0, streak=0;
  return {
    get ratio(){return ratio;},
    get reduced(){return mobile&&ratio<=1;},
    sample(ms){
      if(!mobile||high===low)return false;
      if(ms<=0||ms>250){count=total=streak=0;return false;}
      total+=ms;
      if(++count<60)return false;
      const average=total/count;
      count=total=0;
      const shouldSwitch=ratio===high?average>27:average<19;
      streak=shouldSwitch?streak+1:0;
      if(streak<(ratio===high?2:5))return false;
      ratio=ratio===high?low:high;
      streak=0;
      return true;
    },
  };
}
