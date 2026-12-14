import {recordActivity,recordMemory} from './valley-journal.js';
import {learnPlace,residentKnowledge} from './valley-learning.js';
import {availableTeaching,introduceSkill,recordSkillSuccess,rememberSkillTip,skillProgress} from './valley-skills.js';
import {adviceTopic,adviceTopics,relationshipTopics,rememberAdvice} from './valley-relationships.js';
import {hearMethod,teachableMethod} from './valley-goals.js';

const turnLimit=6, turnDelay=3, replyTimeout=5;
const pairKey=(a,b)=>[a,b].sort().join('\u0000');
const freeToTalk=actor=>actor&&!actor.restPose&&!actor.task?.manualSleep&&
  Math.max(actor.needs.hunger,actor.needs.thirst,actor.needs.fatigue)<70;

export class ValleyConversations {
  constructor(state,canSee,requestReply){
    this.state=state;
    this.canSee=canSee;
    this.requestReply=requestReply;
    this.active=new Map();
    this.pending=new Map();
    this.pairCooldown=new Map();
    this.residentCooldown=new Map();
    this.entries=[];
    this.speechBySpeaker=new Map();
    for(const conversation of state.conversations??=[]){
      for(const turn of conversation.turns)this.addEntry(conversation,turn);
      if(conversation.endedAt==null){
        if(conversation.turns.length>=turnLimit||conversation.participants.some(id=>this.active.has(id)||
            !state.residents.some(actor=>actor.id===id))){
          conversation.endedAt=state.elapsed;
          conversation.endReason=conversation.turns.length>=turnLimit?'Completed':'Interrupted';
          this.setCooldown(conversation);
        }else for(const id of conversation.participants)this.active.set(id,conversation);
      }else this.setCooldown(conversation);
    }
  }

  get(id){return this.active.get(id);}

  speech(){
    for(const [id,line] of this.speechBySpeaker){
      if(line.expiresAt<=this.state.elapsed)this.speechBySpeaker.delete(id);
    }
    return [...this.speechBySpeaker.values()];
  }

  pause(){this.pending.clear();}

  setCooldown(conversation){
    const pair=pairKey(...conversation.participants),end=conversation.endedAt;
    this.pairCooldown.set(pair,Math.max(end+90,this.pairCooldown.get(pair)??0));
    for(const id of conversation.participants){
      this.residentCooldown.set(id,Math.max(end+18,this.residentCooldown.get(id)??0));
    }
  }

  available(a,b){
    const now=this.state.elapsed;
    return !this.get(a.id)&&!this.get(b.id)&&now>=(this.pairCooldown.get(pairKey(a.id,b.id))??0)&&
      now>=Math.max(this.residentCooldown.get(a.id)??0,this.residentCooldown.get(b.id)??0);
  }

  eligible(a,b,climate){
    if(!freeToTalk(a)||!freeToTalk(b)||Math.hypot(a.x-b.x,a.z-b.z)>10)return false;
    const facing=(from,to)=>({...from,yaw:Math.atan2(to.x-from.x,to.z-from.z)});
    return this.canSee(facing(a,b),b,climate)&&this.canSee(facing(b,a),a,climate);
  }

  participants(conversation){
    return conversation.participants.map(id=>this.state.residents.find(actor=>actor.id===id));
  }

  start(speaker,listener,climate,line,requestedTopic){
    if(!listener||!this.available(speaker,listener)||!this.eligible(speaker,listener,climate))return false;
    const method=teachableMethod(speaker,listener);
    const subject=!requestedTopic&&(speaker.goal?.label??method?.label??speaker.lastGoal?.label)||undefined;
    const conversation={id:crypto.randomUUID(),participants:[speaker.id,listener.id],
      topic:requestedTopic??adviceTopic(speaker),...(requestedTopic?{requested:true}:{}),subject,turns:[],
      at:this.state.elapsed,timestamp:Date.now(),nextAt:this.state.elapsed};
    this.state.conversations.push(conversation);
    for(const [actor,peer] of [[speaker,listener],[listener,speaker]]){
      this.active.set(actor.id,conversation);
      delete actor.task;
      delete actor.skillPlan;
      actor.inbox=null;
      actor.yaw=Math.atan2(peer.x-actor.x,peer.z-actor.z);
      actor.needs.social=Math.max(0,actor.needs.social-38);
    }
    recordActivity(this.state,speaker,'dialogue','Started a conversation with '+listener.name+'.',{conversationId:conversation.id});
    this.deliver(conversation,speaker,listener,line);
    return true;
  }

  addEntry(conversation,turn){
    Object.defineProperties(turn,{actor:{value:turn.speaker,configurable:true},
      conversationId:{value:conversation.id,configurable:true}});
    this.entries.push(turn);
  }

  deliver(conversation,speaker,listener,line){
    const previous=conversation.turns.at(-1);
    const asking=conversation.requested&&!previous;
    const known=residentKnowledge(listener).places;
    const leads=asking?[]:residentKnowledge(speaker).places.filter(place=>Object.hasOwn(relationshipTopics,place.kind)&&
      !place.missing&&place.evidence!=='Heard'&&!known.some(fact=>fact.id===place.id));
    const lead=leads.find(place=>place.kind===conversation.topic)??leads.find(place=>place.outcomes.some(outcome=>outcome.success));
    const canCompare=skillProgress(speaker,'cooperation').level>=2||speaker.skills?.tracks.cooperation?.tip;
    const comparison=!asking&&canCompare&&!conversation.turns.some(turn=>turn.speaker===speaker.id&&turn.technique)&&
      residentKnowledge(speaker).places.find(place=>place.kind===conversation.topic&&!place.missing&&place.outcomes.some(outcome=>outcome.success));
    const taught=asking?undefined:availableTeaching(speaker,listener,conversation.topic);
    const method=asking?undefined:teachableMethod(speaker,listener);
    const subject=adviceTopics[conversation.topic];
    const recent=residentKnowledge(speaker).places.findLast(place=>!place.missing&&place.outcomes?.length);
    const priorSite=previous?.factId&&known.find(site=>site.id===previous.factId);
    const intro=conversation.subject?'I’ve been thinking about how to '+conversation.subject[0].toLowerCase()+conversation.subject.slice(1)+'.':undefined;
    const local=!previous?(intro??'Have you found a good place for '+subject+'?'):
      previous.methodKey?'I’ll try that method and see what happens here.':priorSite?'I’ll look for '+priorSite.label+' and check it myself.':
      lead?'I know somewhere we can compare.':method?'I tried something that worked more than once.':
      recent&&!conversation.turns.some(turn=>turn.speaker===speaker.id&&turn.outcomeSite===recent.id)?
        'My last trip to '+recent.label+(recent.outcomes.at(-1).success?' worked out.':' didn’t go as planned.'):
        speaker.personality==='Friendly'?'Thanks for telling me, '+listener.name+'.':
          speaker.personality==='Curious'?'I’ll see whether I get the same result.':'I’ll keep that in mind.';
    const base=typeof line==='string'&&line.trim()?line.trim().slice(0,200):local;
    const text=[base,!previous&&intro&&base!==intro?intro:undefined,lead?'You could try '+lead.label+'.':'',
      comparison?'I’ve had success at '+comparison.label+'.':'',taught?.text,
      method?'A method that worked for me was to '+method.label[0].toLowerCase()+method.label.slice(1)+'.':undefined]
      .filter(Boolean).join(' ');
    const turn={id:crypto.randomUUID(),speaker:speaker.id,listener:listener.id,text,at:this.state.elapsed,
      timestamp:Date.now(),...(lead?{factId:lead.id}:{}),...(comparison?{technique:true}:{}),...(taught?{taughtSkill:taught.skill}:{}),
      ...(method?{methodKey:method.key}:{}),...(recent&&local===base&&base.startsWith('My last trip')?{outcomeSite:recent.id}:{})};
    conversation.turns.push(turn);
    this.addEntry(conversation,turn);
    this.speechBySpeaker.set(speaker.id,{...turn,expiresAt:this.state.elapsed+Math.max(4,Math.min(8,text.length*.045))});
    if(lead){
      learnPlace(this.state,listener,lead,'Heard',speaker,{kind:'conversations',id:turn.id,conversationId:conversation.id,text});
      rememberAdvice(listener,lead.kind,lead,turn,conversation.id);
    }
    if(taught)rememberSkillTip(this.state,listener,taught.skill,turn,conversation.id);
    if(method){
      hearMethod(listener,speaker,method,turn);
      for(const step of method.steps)learnPlace(this.state,listener,{...step.site,kind:step.kind},'Heard',speaker,
        {kind:'conversations',id:turn.id,conversationId:conversation.id,text});
    }
    introduceSkill(this.state,speaker,'cooperation',{kind:'conversations',id:turn.id,conversationId:conversation.id,text});
    introduceSkill(this.state,listener,'cooperation',{kind:'conversations',id:turn.id,conversationId:conversation.id,text});
    recordMemory(this.state,listener,'Lesson','dialogue','I heard '+speaker.name+' say “'+text+'”',
      {topic:'heard:'+speaker.id,source:speaker.id,evidence:'Heard',conversationId:conversation.id});
    conversation.nextAt=this.state.elapsed+turnDelay;
    const exchanged=conversation.turns.slice(-2).some(item=>item.factId||item.technique||item.taughtSkill||item.methodKey||item.outcomeSite);
    if(conversation.turns.length>=turnLimit||conversation.turns.length>=4&&!exchanged)this.finish(conversation,'Completed');
  }

  finish(conversation,reason){
    if(conversation.endedAt!=null)return;
    conversation.endedAt=this.state.elapsed;
    conversation.endReason=reason;
    if(reason==='Completed'){
      const actors=this.participants(conversation);
      for(const [actor,peer] of [actors,[...actors].reverse()]){
        actor.relationships[peer.id]=(Number(actor.relationships[peer.id])||0)+1;
        const activity=recordActivity(this.state,actor,'dialogue','Completed a conversation with '+peer.name+'.',
          {conversationId:conversation.id});
        const technique=conversation.turns.some(turn=>turn.speaker===actor.id&&turn.technique);
        recordSkillSuccess(this.state,actor,'cooperation',activity,peer.id,technique,
          technique?actor.skills?.tracks.cooperation?.tip?.id:undefined);
      }
    }
    this.setCooldown(conversation);
    this.pending.delete(conversation.id);
    for(const id of conversation.participants)this.active.delete(id);
  }

  step(climate){
    this.climate=climate;
    for(const conversation of new Set(this.active.values())){
      const index=conversation.turns.length;
      const actors=this.participants(conversation);
      const speaker=actors[index%2],listener=actors[1-index%2];
      if(!this.eligible(speaker,listener,climate)){
        this.finish(conversation,'Interrupted');
        continue;
      }
      if(this.state.elapsed<conversation.nextAt)continue;
      const wait=this.pending.get(conversation.id);
      if(wait){
        if(this.state.elapsed>=wait.deadline){
          this.pending.delete(conversation.id);
          this.deliver(conversation,speaker,listener);
        }
        continue;
      }
      const request=this.requestReply(speaker,listener,conversation);
      if(!request){this.deliver(conversation,speaker,listener);continue;}
      const token={deadline:this.state.elapsed+replyTimeout};
      this.pending.set(conversation.id,token);
      const finish=line=>{
        if(this.pending.get(conversation.id)!==token||conversation.turns.length!==index)return;
        this.pending.delete(conversation.id);
        if(this.eligible(speaker,listener,this.climate))this.deliver(conversation,speaker,listener,line);
        else this.finish(conversation,'Interrupted');
      };
      request.then(finish,()=>finish());
    }
  }
}
