function openValley(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('character-studio.valley',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('world');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

const journalKey='valley-journal';
const batchSize=128;

export function journalCheckpoint(state,previous={events:0,conversationPrefix:0,completed:new Set()}){
  const events=state.events??[], conversations=state.conversations??[];
  const writes=[];
  if(events.length!==previous.events){
    for(let index=Math.floor(previous.events/batchSize)*batchSize;index<events.length;index+=batchSize){
      writes.push([[journalKey,'events',index],events.slice(index,index+batchSize)]);
    }
  }
  const active=[], completed=new Set(previous.completed);
  let conversationPrefix=previous.conversationPrefix;
  for(let index=conversationPrefix;index<conversations.length;index++){
    const conversation=conversations[index];
    if(conversation.endedAt==null)active.push([index,conversation]);
    else if(!completed.has(index)){
      writes.push([[journalKey,'conversations',index],{index,conversation}]);
      completed.add(index);
    }
  }
  while(completed.delete(conversationPrefix))conversationPrefix++;
  const main={...state,events:undefined,conversations:undefined,journalStorage:{
    events:events.length,conversations:conversations.length,active,
  }};
  return {main,writes,progress:{events:events.length,conversationPrefix,completed}};
}

export function restoreStoredJournal(main,eventBatches,closed){
  if(!main?.journalStorage)return {state:main,progress:undefined};
  const {journalStorage:{events:count,conversations:total,active},...state}=main;
  state.events=[];
  for(const batch of eventBatches)for(const event of batch)state.events.push(event);
  state.conversations=new Array(total);
  for(const {index,conversation} of closed)state.conversations[index]=conversation;
  for(const [index,conversation] of active)state.conversations[index]=conversation;
  if(state.events.length!==count||Object.keys(state.conversations).length!==total)throw Error('Valley journal is incomplete.');
  const conversationPrefix=active.length?active[0][0]:total;
  const completed=new Set(closed.filter(item=>item.index>=conversationPrefix).map(item=>item.index));
  return {state,progress:{events:count,conversationPrefix,completed}};
}

export async function valleyStorage(){
  const db=await openValley();
  const streamRange=stream=>IDBKeyRange.bound([journalKey,stream,0],[journalKey,stream,Infinity]);
  const allJournal=()=>IDBKeyRange.bound([journalKey],[journalKey,[]]);
  const readRequest=request=>new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  const read=key=>readRequest(db.transaction('world').objectStore('world').get(key));
  const write=apply=>new Promise((resolve,reject)=>{
    const tx=db.transaction('world','readwrite');
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error??Error('Valley save was interrupted.'));
    try{
      apply(tx.objectStore('world'));
      tx.commit?.();
    }
    catch(error){tx.abort();reject(error);}
  });
  let progress;
  return {
    async read(){
      const store=db.transaction('world').objectStore('world');
      const [main,events,conversations]=await Promise.all([
        readRequest(store.get('main')),
        readRequest(store.getAll(streamRange('events'))),
        readRequest(store.getAll(streamRange('conversations'))),
      ]);
      const restored=restoreStoredJournal(main,events,conversations);
      progress=restored.progress;
      return restored.state;
    },
    readBuildings:async()=>await read('build-library')??[],
    readPendingProfiles:()=>read('pending-backup-profiles'),
    clearPendingProfiles:()=>write(store=>store.delete('pending-backup-profiles')),
    async write(state,buildings,profiles,{replace=false}={}){
      const next=journalCheckpoint(state,replace?undefined:progress);
      await write(store=>{
        if(replace)store.delete(allJournal());
        for(const [key,value] of next.writes)store.put(value,key);
        store.put(next.main,'main');
        if(buildings)store.put(buildings,'build-library');
        if(profiles)store.put(profiles,'pending-backup-profiles');
      });
      progress=next.progress;
    },
  };
}

export function createSaveQueue(write,onResult){
  let writing, pending=false, finalWrite;
  function start(){
    if(writing||!pending)return;
    pending=false;
    writing=Promise.resolve(write()).then(()=>onResult(true),()=>onResult(false)).finally(()=>{
      writing=null;
      start();
    });
  }
  return {
    request(){if(!finalWrite){pending=true;start();}},
    async drain(){while(writing)await writing;},
    // Queue the last IndexedDB transaction synchronously before the document can be suspended.
    close(){pending=false;return finalWrite??=write();},
  };
}

export async function runValleySession(locks,departure,launch,waitMs=4000){
  if(departure.aborted)return;
  const run=async()=>{
    if(departure.aborted)return;
    let release;
    const left=new Promise(resolve=>{release=resolve;});
    departure.addEventListener('abort',release,{once:true});
    try{
      if(await Promise.race([launch(),left]))await left;
    }finally{
      departure.removeEventListener('abort',release);
    }
  };
  if(!locks)return run();

  const queue=new AbortController();
  const cancelWait=()=>queue.abort();
  const timer=setTimeout(cancelWait,waitMs);
  departure.addEventListener('abort',cancelWait,{once:true});
  let acquired=false;
  try{
    await locks.request('character-studio.valley',{signal:queue.signal},()=>{
      acquired=true;
      clearTimeout(timer);
      return run();
    });
  }catch(error){
    if(departure.aborted)return;
    if(!acquired&&queue.signal.aborted)return 'busy';
    throw error;
  }finally{
    clearTimeout(timer);
    departure.removeEventListener('abort',cancelWait);
  }
}
