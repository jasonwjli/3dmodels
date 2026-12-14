const legacyMemory={decision:'Intention',quota:'Thought',discovery:'Lesson',wish:'Thought','wish-granted':'Lesson',dialogue:'Lesson'};
const memoryOnly=new Set(['decision','quota','discovery','wish-granted']);
export const journalVersion=2;

export function migrateJournals(state){
  if(state.journalVersion===journalVersion)return;
  const actorNames=new Map(state.residents.map(actor=>[actor.id,actor.name]));
  for(const actor of state.residents){
    actor.memory=(actor.memory??[]).flatMap(entry=>{
      const label=legacyMemory[entry.kind];
      if(!label)return [];
      let text=entry.text;
      if(entry.kind==='discovery')text=text.replace(/^Discovered /,'I found ');
      if(entry.kind==='quota')text='I can take a break while I wait.';
      if(entry.kind==='dialogue'){
        if(text.startsWith('To '))return [];
        for(const [source,name] of actorNames){
          if(source===actor.id||!text.startsWith(name+': '))continue;
          return [{...entry,label,source,text:'I heard '+name+' say “'+text.slice(name.length+2)+'”'}];
        }
        text='I remember hearing '+text;
      }
      return [{...entry,label,text}];
    });
  }
  const events=state.events??[];
  state.events=events.flatMap((entry,index)=>{
    if(memoryOnly.has(entry.kind))return [];
    if(entry.kind!=='dialogue')return [entry];
    const next=events[index+1];
    const sender=actorNames.get(next?.actor), listener=actorNames.get(entry.actor);
    if(next?.kind==='dialogue'&&next.at===entry.at&&sender&&listener&&
        entry.text.startsWith(sender+': ')&&next.text==='To '+listener+': '+entry.text.slice(sender.length+2))return [];
    return [entry];
  });
  state.journalVersion=journalVersion;
}

export function recordActivity(state,actor,kind,text,details={}){
  const entry={id:crypto.randomUUID(),kind,text,at:state.elapsed,timestamp:Date.now(),actor:actor.id,...details};
  state.events.push(entry);
  return entry;
}

export function recordMemory(state,actor,label,kind,text,details={}){
  const previous=details.topic&&actor.memory.findLast(entry=>entry.topic===details.topic);
  if(previous?.text===text)return previous;
  const entry={id:crypto.randomUUID(),label,kind,text,at:state.elapsed,timestamp:Date.now(),actor:actor.id,...details};
  actor.memory.push(entry);
  return entry;
}

export function journalAge(entry,elapsed,now){
  const seconds=Math.max(0,Number.isFinite(entry.timestamp)?(now-entry.timestamp)/1000:elapsed-entry.at);
  if(seconds<60)return 'Just now';
  if(seconds<3600){
    const minutes=Math.floor(seconds/60);
    return minutes+(minutes===1?' min ago':' mins ago');
  }
  if(seconds<86400){
    const hours=Math.floor(seconds/3600);
    return hours+(hours===1?' hour ago':' hours ago');
  }
  const days=Math.floor(seconds/86400);
  return days+(days===1?' day ago':' days ago');
}

const dayMs=86400000;
const dateFormatters=new Map();
const noEntries=[];

export function entriesForResident(mode,resident,entries=noEntries){
  if(!resident)return noEntries;
  if(mode==='memory')return resident.memory??noEntries;
  if(mode==='knowledge')return resident.knowledge?.revisions??noEntries;
  if(mode==='skills')return resident.skills?.milestones??noEntries;
  if(mode==='conversations')return entries.filter(entry=>entry.speaker===resident.id||entry.listener===resident.id);
  return entries.filter(entry=>entry.actor===resident.id);
}

export function journalDay(timestamp,timezone){
  if(!dateFormatters.has(timezone))dateFormatters.set(timezone,new Intl.DateTimeFormat('en-CA',{
    timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',
  }));
  const parts=dateFormatters.get(timezone).formatToParts(timestamp);
  const get=type=>parts.find(part=>part.type===type).value;
  return get('year')+'-'+get('month')+'-'+get('day');
}

export function shiftJournalDay(day,offset){
  return new Date(Date.parse(day)+offset*dayMs).toISOString().slice(0,10);
}

export function journalEntryTime(entry,beganAt){
  return Number.isFinite(entry.timestamp)?entry.timestamp:beganAt+entry.at*1000;
}

export function entriesOnJournalDays(entries,beganAt,timezone,first,last){
  // UTC bounds with room for any local offset avoid formatting unrelated entries.
  const earliest=Date.parse(first)-dayMs, latest=Date.parse(last)+2*dayMs;
  const matching=[];
  for(let index=entries.length-1;index>=0;index--){
    const entry=entries[index],timestamp=journalEntryTime(entry,beganAt);
    if(!Number.isFinite(timestamp)||timestamp<earliest||timestamp>=latest)continue;
    const day=journalDay(timestamp,timezone);
    if(day>=first&&day<=last)matching.push({entry,timestamp});
  }
  return matching.sort((a,b)=>b.timestamp-a.timestamp);
}

export function createJournalIndex(){
  let sources=new WeakMap(), zone, began;
  function buckets(entries,beganAt,timezone,mode){
    if(zone!==timezone||began!==beganAt){
      sources=new WeakMap();
      zone=timezone;
      began=beganAt;
    }
    let source=sources.get(entries);
    if(!source||source.count>entries.length){
      source={count:0,byDay:new Map()};
      sources.set(entries,source);
    }
    for(;source.count<entries.length;source.count++){
      const entry=entries[source.count],timestamp=journalEntryTime(entry,beganAt);
      if(!Number.isFinite(timestamp))continue;
      const day=journalDay(timestamp,timezone);
      for(const id of mode==='conversations'?[entry.speaker,entry.listener]:[entry.actor]){
        const key=id+'\0'+day;
        if(!source.byDay.has(key))source.byDay.set(key,[]);
        source.byDay.get(key).push(source.count);
      }
    }
    return source.byDay;
  }
  return {
    range(entries,actor,beganAt,timezone,first,last,mode){
      if(!actor||!first||!last)return [];
      const byDay=buckets(entries,beganAt,timezone,mode), rows=[];
      for(let day=first;day<=last;day=shiftJournalDay(day,1)){
        for(const index of byDay.get(actor+'\0'+day)??[]){
          const entry=entries[index];
          rows.push({entry,timestamp:journalEntryTime(entry,beganAt)});
        }
      }
      // Preserve the existing most-recent insertion order for equal timestamps.
      return rows.reverse().sort((a,b)=>b.timestamp-a.timestamp);
    },
    days(entries,actor,beganAt,timezone,mode){
      const prefix=actor+'\0';
      return [...buckets(entries,beganAt,timezone,mode).keys()]
        .filter(key=>key.startsWith(prefix)).map(key=>key.slice(prefix.length)).sort();
    },
  };
}
