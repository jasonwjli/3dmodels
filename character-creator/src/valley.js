import './mobile-touch.css';
import './valley.css';
import {readProfiles} from './profile-store.js';
import {restoreClothing} from './outfits.js';
import {createValleyView} from './valley-view.js';
import {createSaveQueue,runValleySession,valleyStorage} from './valley-storage.js';
import {createValleyBackup,finishBackupProfiles,parseValleyBackup} from './valley-backup.js';
import {localClimate,valleyCalendar,valleyWeatherIcon} from './valley-climate.js';
import {fetchValleyWeather} from './valley-weather-api.js';
import {createWeatherSound} from './valley-storm.js';
import {bindMapInspection} from './valley-inspection.js';
import {bindMinimapDrag,bindValleyStick,createResidentFollowGesture,lookInput,mountPanelControls,movementInput} from './valley-controls.js';
import {createJournalIndex,entriesForResident,journalAge,journalDay,shiftJournalDay} from './valley-journal.js';
import {knowledgeStatus} from './valley-learning.js';
import {skillLevels,skillNames,skillProgress} from './valley-skills.js';
import {relationshipTopics} from './valley-relationships.js';
import {planterRecipe,projectFor,totalWork} from './valley-crafting.js';
import {createResidentAI,residentAIErrorMessage} from './valley-resident-ai.js';
import publishedUpdates from '../world-updates.json';
import {addResident,applyWorldUpdates,atCamp,captureBuildings,changeOutfit,initializeStarterLayout,maxResidents,placeBuilding,resetValley,restoreValley,valleyNameLimit,ValleySimulation} from './valley-sim.js';
import {bridgeCrossings,camp,makeNavigator,terrainHeight,valleySites,worldSize} from './valley-terrain.js';
import fieldPortrait from './portraits/624700b7.jpg?no-inline';
import athleticPortrait from './portraits/60171efe.jpg?no-inline';
import leanPortrait from './portraits/894b7e6b.jpg?no-inline';
import stockyPortrait from './portraits/97861c5c.jpg?no-inline';

const $=id=>document.getElementById(id);
const movementKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight']);
const cameraKeys=new Set(['ArrowUp','ArrowLeft','ArrowDown','ArrowRight']);
const keys=new Set();
const touchLayout=matchMedia('(any-pointer: coarse) and (max-width: 1100px)');
const compactPanel=matchMedia('(max-width:760px) and (orientation:portrait), (orientation:landscape) and (max-height:500px)');
const labels={hunger:'Hunger',thirst:'Thirst',fatigue:'Fatigue',social:'Social'};
const clothes=[['starting','Starting outfit'],['casual','Casual clothes'],['tracksuit','Sportswear'],['workwear','Outdoor clothes']];
const residentPortraits={field:fieldPortrait,'60171efe':athleticPortrait,'894b7e6b':leanPortrait,'97861c5c':stockyPortrait};
const waitingForDecision='Waiting for an AI decision';
const api=(route)=>new URL(import.meta.env.BASE_URL+'api/valley/'+route,document.baseURI);
const hostedValley=location.pathname.startsWith('/valley/');
const residentAI=createResidentAI({origin:import.meta.env.VITE_VALLEY_LOGIN_ORIGIN?.trim(),
  clientId:import.meta.env.VITE_VALLEY_CLIENT_ID?.trim(),endpoint:'/valley/api/decide'});
const element=(tag,text)=>{
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  return node;
};
let state,storage,view,simulation,climate,selected,detail;
let buildings=[],placingBuild,pendingDecision,resetting=false,leaving=false;
const departure=new AbortController();
let selectedBuildTile,selectedBuildName='';
let overview=true;
let panel='memory',compactPane='residents',paused=false,provider='Local behavior rules',saveStatus='Local save';
let journalStamp='',noticeTimer,lastWeatherCheck=0,weatherPending=false,touchRun=false;
const weatherSound=createWeatherSound();
const dialogOpen=()=>Boolean(document.querySelector('dialog[open]'));
const moveStick=bindValleyStick($('move-stick'),()=>Boolean(simulation)&&(!paused||!simulation.possessed)&&!resetting&&!dialogOpen());
const lookStick=bindValleyStick($('look-stick'),()=>!resetting&&!dialogOpen());

function clearInputs(){
  keys.clear();
  moveStick.reset();
  lookStick.reset();
}

function focusCamera(actor,possessed=false){
  clearInputs();
  overview=!actor;
  $('overview-hint').hidden=!overview;
  view.setFocus(actor,possessed);
}

function updateTouchControls(){
  $('touch-controls').hidden=!touchLayout.matches;
  $('move-stick').setAttribute('aria-label',simulation.possessed?'Move resident joystick':'Move camera joystick');
  $('touch-actions').hidden=!simulation.possessed;
}

function notice(message,sticky=false){
  clearTimeout(noticeTimer);
  $('notice').textContent=message;
  if(!sticky)noticeTimer=setTimeout(()=>$('notice').textContent='',4500);
}

async function request(route,options){
  const response=await fetch(api(route),options);
  if(!response.ok)throw Error('HTTP '+response.status);
  return response.json();
}

async function ask(prompt){
  const requestDecision=residentAI.decide(prompt);
  pendingDecision=requestDecision;
  try{
    const decision=await requestDecision;
    if(pendingDecision===requestDecision){
      provider=decision?'AI model connected':residentAI.signedIn()?'Local behavior active':'Local behavior rules';
    }
    return decision;
  }catch(error){
    if(pendingDecision===requestDecision)provider=residentAIErrorMessage(error);
    return null;
  }finally{
    if(pendingDecision===requestDecision)pendingDecision=null;
    updateAISignIn();
  }
}

function updateAISignIn(){
  if(!residentAI||!simulation)return;
  const button=$('valley-ai-login');
  const signedIn=residentAI.signedIn();
  simulation.ask=signedIn?ask:null;
  setControlIcon(button,signedIn?'signout':'signin',signedIn?'AI sign out':'AI sign in');
  button.toggleAttribute('data-signed-in',signedIn);
  if(signedIn)button.setAttribute('aria-haspopup','dialog');
  else button.removeAttribute('aria-haspopup');
  const status=$('valley-ai-status'), label=signedIn?'AI signed in':'AI signed out';
  if(status.textContent!==label)status.textContent=label;
  status.hidden=false;
}

async function setupResidentAI(){
  if(!residentAI)return;
  const button=$('valley-ai-login'), signOutDialog=$('valley-ai-signout');
  button.hidden=false;
  button.disabled=true;
  const changeSession=async(signingOut)=>{
    button.disabled=true;
    try{
      checkpoint();
      await saves.drain();
      if(signingOut&&residentAI.signedIn()){
        simulation.pauseDecisions();
        const logout=residentAI.signOut();
        provider='Local behavior rules';
        updateAISignIn();
        await logout;
      }else if(!signingOut)await residentAI.signIn();
    }catch{
      notice(signingOut?'Could not complete AI sign-out.':'AI sign-in unavailable. Local behavior is active.');
    }finally{
      button.disabled=false;
    }
  };
  button.onclick=()=>{
    if(!residentAI.signedIn())return changeSession(false);
    clearInputs();
    signOutDialog.returnValue='';
    signOutDialog.showModal();
  };
  signOutDialog.onclose=()=>{
    if(signOutDialog.returnValue==='signout')return changeSession(true);
  };
  try{
    await residentAI.completeSignIn();
    if(residentAI.signedIn())provider=waitingForDecision;
  }catch{
    notice(residentAI.signedIn()?'Could not refresh Valley AI. Local behavior is active.':
      'AI sign-in was not completed. Local behavior is active.');
  }
  updateAISignIn();
  button.disabled=false;
}

let catalogVersion=1,savedCatalogVersion=0;
async function writeCheckpoint(){
  const version=catalogVersion;
  await storage.write(state,version>savedCatalogVersion?buildings:undefined);
  savedCatalogVersion=Math.max(savedCatalogVersion,version);
}

const saves=createSaveQueue(writeCheckpoint,success=>{saveStatus=success?'Saved':'Save failed';});

function checkpoint(){
  if(storage&&state&&!resetting&&!leaving)saves.request();
}

function leaveValley(){
  if(leaving)return;
  leaving=true;
  try{
    clearInputs();
    simulation?.pauseDecisions();
    simulation?.finishMovement();
    if(simulation&&!resetting)saves.close().catch(()=>{});
  }finally{
    // A new page can open the save as soon as the final write transaction has been queued.
    departure.abort();
  }
}

async function refreshWeather(){
  if(!state.location||weatherPending)return;
  lastWeatherCheck=Date.now();
  const location=state.location;
  weatherPending=true;
  try{
    const weather=hostedValley?await fetchValleyWeather(location.lat,location.lon):
      await request('weather?'+new URLSearchParams(location),{signal:AbortSignal.timeout(8000)});
    if(weather.available===false)throw Error('Live weather unavailable');
    if(state.location===location){
      state.weather=weather;
      checkpoint();
    }
  }catch{
    if(state.location===location)notice(state.weather?'Weather service unavailable. Showing the last update.':'Weather service unavailable. Using simulated seasonal weather.');
  }finally{
    weatherPending=false;
    if(state.location&&state.location!==location)refreshWeather();
  }
}

function weatherWindAngle(){
  return climate.wind>=.5?Math.round(Math.atan2(climate.windX,-climate.windZ)*180/Math.PI):null;
}

function weatherSummary(angle=weatherWindAngle()){
  const weather=state.weather;
  const source=!weather?'Simulated weather':Date.now()-weather.fetchedAt>930000?'Cached weather':'Live weather';
  const compass=['N','NE','E','SE','S','SW','W','NW'];
  const direction=angle===null?'':' toward '+compass[(Math.round(angle/45)+8)%8];
  return [climate.label,climate.season,Math.round(climate.temperature)+'°C',source,
    'Wind '+Math.round(climate.wind)+' km/h'+direction,'Gusts '+Math.round(climate.gusts)+' km/h'].join(' · ');
}

function updateLocationWeather(){
  const summary=weatherSummary();
  const details=$('location-weather');
  if(details.textContent!==summary)details.textContent=summary;
}

const seasonIcons={Spring:'sprout',Summer:'wake',Fall:'leaf',Winter:'snow'};
let headerWeatherStamp;
function updateHeaderWeather(){
  const angle=weatherWindAngle(), summary=weatherSummary(angle), condition=valleyWeatherIcon(climate);
  const stamp=[summary,condition,angle].join('/');
  if(stamp===headerWeatherStamp)return;
  headerWeatherStamp=stamp;
  const header=$('world-weather');
  header.hidden=false;
  header.title=summary;
  header.setAttribute('aria-label',summary);
  $('weather-season-icon').setAttribute('href','#journal-icon-'+seasonIcons[climate.season]);
  $('weather-condition-icon').setAttribute('href','#journal-icon-'+condition);
  $('weather-temperature').textContent=Math.round(climate.temperature)+'°C';
  $('weather-wind-icon').setAttribute('href',angle===null?'#journal-icon-wind':'#journal-icon-direction');
  $('weather-wind-arrow').style.transform=angle===null?'':'rotate('+angle+'deg)';
  $('weather-wind-speed').textContent=Math.round(climate.wind)+' km/h';
}

const actorName=id=>state.residents.find(actor=>actor.id===id)?.name??'Resident';
const journalPageSize=80,emptyJournal=[];
const journalRanges={};
const journalIndex=createJournalIndex();
const journalTitles={memory:'memory',events:'activity',knowledge:'knowledge',skills:'skills',conversations:'conversations',wishes:'Wish Tree'};
let journalPage=journalPageSize,journalScope='',historyView;

function journalSource(mode,actor){
  if(!actor)return emptyJournal;
  if(mode==='conversations')return simulation.dialogue.entries;
  if(mode==='events')return state.events;
  if(mode==='wishes')return state.wishes;
  return entriesForResident(mode,actor);
}

function journalRange(cache,actor,timezone,first,last,mode){
  const entries=journalSource(mode,actor);
  const key=[actor?.id,timezone,first,last,state.beganAt,entries.length,mode].join('/');
  const previous=journalRanges[cache];
  if(previous?.entries===entries&&previous.key===key)return previous.rows;
  let rows=journalIndex.range(entries,actor?.id,state.beganAt,timezone,first,last,mode);
  if(mode==='conversations'){
    const seen=new Set();
    rows=rows.filter(({entry})=>{
      if(seen.has(entry.conversationId))return false;
      seen.add(entry.conversationId);
      return true;
    });
  }
  journalRanges[cache]={entries,key,rows};
  return rows;
}

function valleyIcon(icon){
  const namespace='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(namespace,'svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const use=document.createElementNS(namespace,'use');
  use.setAttribute('href','#journal-icon-'+icon);
  svg.append(use);
  return svg;
}

function setControlIcon(button,icon,label=button.textContent.trim()){
  if(button.dataset.compactIcon===icon&&button.dataset.compactLabel===label)return;
  const svg=valleyIcon(icon);
  svg.classList.add('compact-control-icon');
  const text=element('span',label);
  text.className='compact-control-label';
  button.dataset.compactIcon=icon;
  button.dataset.compactLabel=label;
  button.title=label;
  button.setAttribute('aria-label',label);
  button.replaceChildren(svg,text);
}

function installCompactControls(){
  const icons={location:'pin',pause:'pause','cancel-map-action':'close','remove-map-object':'delete','sleep-action':'sleep',
    'touch-run':'run','touch-sleep':'sleep','touch-action':'interact','show-residents':'person','add-resident':'add',overview:'overview',possess:'control',
    'open-builds':'box','open-backups':'backup','open-reset':'reset','cancel-valley-name':'close','confirm-join':'add',
    locate:'locate','weather-sound':'mute','skip-location':'close','close-builds':'close','export-backup':'download',
    'choose-backup':'upload','retry-backup-profiles':'reset','close-backups':'close','restore-backup':'upload','cancel-reset':'close',
    'confirm-reset':'reset'};
  for(const [id,icon] of Object.entries(icons))setControlIcon($(id),icon);
  for(const [selector,icon] of [['#rename-valley-form button[type=submit]','save'],['#location-form button[type=submit]','save'],
    ['#join-dialog button[value=cancel]','close'],['.library-link','back']])setControlIcon(document.querySelector(selector),icon);
  document.querySelector('.library-link').setAttribute('aria-label','Back to Character Library');
  const panels={memory:'memory',events:'activity',knowledge:'book',skills:'skills',conversations:'transcript',wishes:'wish'};
  for(const button of document.querySelectorAll('button[data-panel],button[data-history-panel]')){
    setControlIcon(button,panels[button.dataset.panel??button.dataset.historyPanel]);
  }
}

function journalIcon(icon,label){
  const button=element('button');
  button.type='button';
  button.className='journal-icon-button';
  button.title=label;
  button.setAttribute('aria-label',label);
  button.append(valleyIcon(icon));
  return button;
}

function journalRecord(entry,title){
  const row=element('article');
  row.className='record';
  row.append(element('small',title),element('p',entry.text));
  if(entry.conversationId||entry.sources?.length||entry.source&&typeof entry.source==='object'){
    const button=entry.conversationId?journalIcon('transcript','Open transcript'):journalIcon('evidence','View evidence');
    button.classList.add('journal-more');
    button.onclick=()=>openJournalDetail(entry);
    row.append(button);
  }
  return row;
}

function openJournalDetail(entry){
  if(!selected)return;
  const dialog=$('journal-detail'), list=$('journal-detail-entries');
  const source=entry.source;
  const conversationId=entry.conversationId??source?.conversationId;
  const conversation=conversationId&&state.conversations.find(item=>item.id===conversationId);
  if(conversation?!conversation.participants.includes(selected.id):entry.actor!==selected.id)return;
  let selectedRow;
  if(conversation){
    $('journal-detail-heading').textContent=conversation.participants.map(actorName).join(' and ');
    list.replaceChildren(element('p',conversation.endReason??'In progress'),...conversation.turns.map(turn=>{
      const date=new Date(turn.timestamp).toLocaleString('en',{timeZone:climate.timezone});
      const row=journalRecord(turn,actorName(turn.speaker)+' → '+actorName(turn.listener)+' · '+date);
      if(turn.id===(source?.id??entry.id))selectedRow=row;
      return row;
    }));
  }else if(source||entry.sources?.length){
    $('journal-detail-heading').textContent=entry.label;
    const citations=entry.sources?.length?entry.sources:[source];
    list.replaceChildren(...citations.map(citation=>{
      const records=journalSource(citation.kind,selected);
      const original=citation.id&&records?.find(row=>row.id===citation.id&&row.actor===selected.id);
      return journalRecord({text:original?.text??citation.text},journalTitles[citation.kind]??'Evidence');
    }));
  }else{
    $('journal-detail-heading').textContent='Conversation';
    list.replaceChildren(element('p','This transcript is unavailable.'));
  }
  clearInputs();
  dialog.showModal();
  list.scrollTop=0;
  selectedRow?.scrollIntoView({block:'nearest'});
}

function renderDatedJournal(container,rows,limit,mode,ages,empty,loadMore){
  const cards=rows.slice(0,limit).map(({entry},index)=>{
    const title=mode==='conversations'?actorName(entry.speaker)+' and '+actorName(entry.listener):
      mode==='events'?actorName(entry.actor):[entry.label,entry.evidence,entry.status].filter(Boolean).join(' · ');
    return journalRecord(entry,title+' · '+ages[index]);
  });
  if(rows.length>limit){
    const more=journalIcon('more','Show more entries');
    more.classList.add('journal-more');
    more.onclick=()=>{
      loadMore();
      (container.querySelector('.journal-more')??container).focus({preventScroll:true});
    };
    cards.push(more);
  }
  container.replaceChildren(...(cards.length?cards:[element('p',empty)]));
}

function updateJournalHistory(now=Date.now()){
  if(!historyView||!$('journal-history').open)return;
  const {mode,actor,timezone,limit}=historyView;
  const date=$('history-date'), list=$('history-entries');
  const day=date.validity.valid?date.value:'';
  const rows=day?journalRange('history',actor,timezone,day,day,mode):emptyJournal;
  const ages=rows.slice(0,limit).map(({timestamp})=>journalAge({timestamp},state.elapsed,now));
  const stamp=[mode,day,rows.length,rows[0]?.timestamp,limit,...ages].join('/');
  if(stamp===historyView.stamp)return;
  historyView.stamp=stamp;
  renderDatedJournal(list,rows,limit,mode,ages,day?'No entries for this date.':'Choose a date to see its history.',()=>{
    historyView.limit+=journalPageSize;
    updateJournalHistory();
  });
}

function setupJournalHistory(){
  const dialog=$('journal-history'), date=$('history-date');
  const tabs=dialog.querySelectorAll('[data-history-panel]');
  const setMode=mode=>{
    if(!historyView)return;
    historyView.mode=mode;
    historyView.limit=journalPageSize;
    $('history-heading').textContent=historyView.actor.name+'’s '+journalTitles[mode]+' history';
    for(const tab of tabs){
      tab.setAttribute('aria-pressed',String(tab.dataset.historyPanel===mode));
    }
    $('history-entries').scrollTop=0;
    updateJournalHistory();
  };
  for(const tab of tabs)tab.onclick=()=>setMode(tab.dataset.historyPanel);
  $('open-journal-history').onclick=()=>{
    if(panel==='wishes'||!selected)return;
    clearInputs();
    const now=Date.now(),timezone=climate.timezone,today=journalDay(now,timezone);
    const recentStart=shiftJournalDay(today,-2);
    let oldest=today,latestOlder='';
    for(const tab of tabs){
      const mode=tab.dataset.historyPanel;
      const days=journalIndex.days(journalSource(mode,selected),selected.id,state.beganAt,timezone,mode);
      if(days[0]&&days[0]<oldest)oldest=days[0];
      if(mode===panel)latestOlder=days.findLast(day=>day<recentStart)??'';
    }
    historyView={mode:panel,actor:selected,timezone,limit:journalPageSize};
    $('history-timezone').textContent='Dates in Valley time ('+timezone+').';
    date.min=oldest;
    date.max=today;
    date.value=latestOlder||today;
    dialog.showModal();
    setMode(panel);
  };
  date.oninput=()=>{
    if(!historyView)return;
    historyView.limit=journalPageSize;
    $('history-entries').scrollTop=0;
    updateJournalHistory();
  };
  $('close-journal-history').onclick=()=>dialog.close();
  $('close-journal-detail').onclick=()=>$('journal-detail').close();
  dialog.onclose=()=>{if(!dialog.open)historyView=null;};
}

function setupValleyName(){
  const button=$('valley-name-button'), dialog=$('rename-valley-dialog'), input=$('valley-name-input');
  const updateName=()=>{
    $('valley-name').textContent=state.name;
    button.title='Rename '+state.name;
    button.setAttribute('aria-label','Rename Valley ('+state.name+')');
    document.title=state.name+' · Character Studio';
  };
  input.maxLength=valleyNameLimit;
  input.oninput=()=>input.setCustomValidity('');
  button.disabled=false;
  button.onclick=()=>{
    clearInputs();
    input.value=state.name;
    input.setCustomValidity('');
    dialog.showModal();
    input.select();
  };
  $('cancel-valley-name').onclick=()=>dialog.close();
  $('rename-valley-form').onsubmit=event=>{
    event.preventDefault();
    if(!dialog.open)return;
    const name=input.value.trim();
    if(!name){
      input.setCustomValidity('Enter a Valley name.');
      input.reportValidity();
      return;
    }
    state.name=name.slice(0,valleyNameLimit).trimEnd();
    updateName();
    checkpoint();
    dialog.close();
  };
  updateName();
}

function updateJournal(){
  const journal=$('journal');
  const entries=journalSource(panel,selected), now=Date.now();
  const wishes=panel==='wishes';
  $('journal-toolbar').classList.toggle('journal-wishes',wishes);
  const hiddenByPanel=!$('build-library').hidden||compactPanel.matches&&compactPane==='residents';
  $('open-journal-history').hidden=wishes||hiddenByPanel;
  $('open-journal-history').disabled=!selected;
  const period=panel==='skills'?'Skill progress':panel==='knowledge'?'Current knowledge':'Last 3 days';
  const journalName=journalTitles[panel];
  $('journal-view-name').textContent=journalName[0].toUpperCase()+journalName.slice(1);
  $('journal-period').textContent=selected?selected.name+' · '+period:period;
  if(historyView&&historyView.actor!==selected){
    $('journal-detail').close();
    $('journal-history').close();
    historyView=null;
  }
  updateJournalHistory(now);
  if(hiddenByPanel)return;
  const timezone=climate.timezone, today=journalDay(now,timezone);
  const scope=[panel,selected?.id,timezone,today].join('/');
  if(scope!==journalScope){journalPage=journalPageSize;journalScope=scope;}
  const facts=panel==='knowledge'?(selected?.knowledge?.places??emptyJournal):emptyJournal;
  const showSkills=panel==='skills'&&selected;
  const skills=showSkills?Object.entries(skillNames).map(([id,label])=>({id,label,...skillProgress(selected,id)})):[];
  const rows=wishes||panel==='knowledge'||panel==='skills'?emptyJournal:journalRange('recent',selected,timezone,shiftJournalDay(today,-2),today,panel);
  const ages=rows.slice(0,journalPage).map(({timestamp})=>journalAge({timestamp},state.elapsed,now));
  const actorWishes=wishes?entriesForResident(panel,selected,entries):emptyJournal;
  const grantedCount=actorWishes.filter(wish=>wish.grant).length;
  const stamp=[scope,wishes?actorWishes.length:panel==='knowledge'?entries.length:rows.length,
    rows[0]?.entry.id??rows[0]?.entry.text,facts.length,grantedCount,journalPage,
    ...skills.map(skill=>[skill.level,skill.successes,skill.source?.id].join(':')),...ages].join('/');
  if(stamp===journalStamp)return;
  journalStamp=stamp;
  journal.setAttribute('aria-label',(selected?.name??'Resident')+' '+journalTitles[panel]);
  if(!selected){
    journal.replaceChildren(element('p','Select a resident to see their journal.'));
    return;
  }
  if(showSkills){
    const techniques={foraging:'Check a grove for ripe food before gathering.',
      wayfinding:'Reuse a proven route and compare it with a new route.',
      cooperation:'Share a firsthand result when comparing approaches.'};
    const cards=skills.map(skill=>{
      const {id,label,level,source,next,successes,contexts}=skill;
      const progress=successes+' successful attempts across '+contexts+' contexts.'+
        (skill.techniques?' '+skill.techniques+' successful uses of techniques.':'');
      const row=journalRecord({actor:selected.id,label,source,text:progress},label+' · '+skillLevels[level]);
      if(next){
        const goal=next.successes+' successes across '+next.contexts+' contexts';
        const practice=next.techniques?' and '+next.techniques+' technique successes'+
          (next.techniqueContexts?' across '+next.techniqueContexts+' contexts':''):'';
        row.append(element('p','Next level needs '+goal+practice+'.'));
      }else if(level===0)row.append(element('p','Learn from a relevant experience or tip to get started.'));
      if(level>=2)row.append(element('p',techniques[id]));
      if(level>=3&&id==='wayfinding')row.append(element('p','Combine familiar stops into one trip.'));
      if(level===4&&id==='cooperation')row.append(element('p','Teach a technique you have used successfully.'));
      return row;
    });
    journal.replaceChildren(...cards);
    return;
  }
  if(panel==='knowledge'){
    const revisions=new Map(entries.map(item=>[item.id,item]));
    const cards=facts.map(fact=>{
      const revision=revisions.get(fact.lastRevisionId);
      const text=revision?.text??'Saved knowledge about '+fact.label+'.';
      const row=journalRecord({...revision,text},fact.label+' · '+knowledgeStatus(fact)+' · '+fact.evidence);
      if(fact.outcomes.length){
        const successes=fact.outcomes.filter(outcome=>outcome.success).length;
        row.append(element('p',successes+' of '+fact.outcomes.length+' recent attempts worked.'));
      }
      return row;
    });
    journal.replaceChildren(...(cards.length?cards:[element('p','No knowledge to review yet.')]));
    return;
  }
  if(!wishes){
    const empty=panel==='memory'?'No memories in the last 3 days.':'No '+journalTitles[panel]+' in the last 3 days.';
    renderDatedJournal(journal,rows,journalPage,panel,ages,empty,()=>{journalPage+=journalPageSize;updateJournal();});
    return;
  }
  const cards=actorWishes.slice(-80).reverse().map(entry=>{
    const location=[...valleySites(state),...state.grants].find(site=>site.id===(entry.grantSiteId??entry.grant));
    const siteLabel=entry.grantSiteLabel??location?.label;
    const status=entry.grant?'Granted'+(siteLabel?' · '+siteLabel:''):'Pending';
    const row=journalRecord(entry,entry.name+' · '+status);
    row.append(element('code','Wish ID: '+entry.id));
    return row;
  });
  journal.replaceChildren(...(cards.length?cards:[element('p',selected.name+' hasn’t made a wish yet.')]));
}

function controlActor(id){
  touchRun=false;
  $('touch-run').setAttribute('aria-pressed','false');
  simulation.takeControl(id);
  focusCamera(id?selected:null,Boolean(id));
  setControlIcon($('possess'),id?'release':'control',id?'Release control':'Take control');
  $('control-hint').hidden=!id;
  updateTouchControls();
  updateMapHint();
  $('overview').disabled=Boolean(id);
  updateDetail();
}

function updateMapHint(){
  const hint=placingBuild?'Place '+placingBuild.label:simulation.possessed?'Fast travel':'Jump camera';
  const caption=$('minimap-hint'), control=$('minimap-control');
  caption.textContent=placingBuild?.label??'';
  caption.hidden=!placingBuild;
  control.title=hint;
  control.setAttribute('aria-label',hint+' using the minimap');
}

const visibleWorksites=new Set();

function captureCatalog(){
  const size=buildings.length;
  captureBuildings(buildings,state);
  if(size!==buildings.length)catalogVersion++;
}

function refreshCraftingModels(){
  const worksites=simulation.worksites;
  const active=new Set(worksites.map(site=>site.id));
  for(const id of visibleWorksites){
    if(active.has(id))continue;
    view.removeSite(id);
    visibleWorksites.delete(id);
  }
  for(const site of worksites){
    view.addSite(site);
    visibleWorksites.add(site.id);
  }
  for(const site of simulation.places){
    if(site.type==='planter')view.addSite(site);
  }
  if(state.grants.some(site=>site.type==='planter')&&!buildings.some(build=>build.type==='planter'))captureCatalog();
}

function refreshBuildings(){
  simulation.updateBridges();
  view.setCrossings(simulation.crossings);
  simulation.places.forEach(place=>view.addSite(place));
  captureCatalog();
  refreshCraftingModels();
}

function buildAt(build,point){
  const starterCount=state.starterLayout.length;
  if(!point||!placeBuilding(state,build,point,{season:climate.season})){
    const groundHint=build.type==='bridge'?'Place the bridge over a narrow river crossing.':'Choose clear, dry ground for '+build.label+'.';
    notice(state.starterMode?groundHint+' Leave space around saved starter builds.':groundHint);
    return false;
  }
  build.x=point.x;
  build.z=point.z;
  placingBuild=null;
  updateMapHint();
  refreshBuildings();
  journalStamp='';
  updateJournal();
  checkpoint();
  notice(build.label+(state.starterLayout.length>starterCount?' built and saved for future Valleys.':' built.'));
  return true;
}

function pointOnMinimap(x,y){
  const bounds=$('minimap').getBoundingClientRect();
  return {
    x:((x-bounds.left)/bounds.width-.5)*worldSize,
    z:((y-bounds.top)/bounds.height-.5)*worldSize,
  };
}

function bindBuildTile(tile,build){
  let drag,suppressClick=false;
  const ghost=$('build-ghost');
  const finish=event=>{
    if(drag?.id!==event.pointerId)return;
    suppressClick=drag.active;
    drag=null;
    ghost.hidden=true;
    if(!suppressClick||event.type!=='pointerup')return;
    const target=document.elementFromPoint(event.clientX,event.clientY);
    const point=target?.closest('#minimap-control')?pointOnMinimap(event.clientX,event.clientY):
      target?.closest('#scene')?view.placementPoint(event.clientX,event.clientY):null;
    if(point)buildAt(build,point);
    else notice('Drop the item on the map or minimap.');
  };
  tile.onpointerdown=event=>{
    if(event.button!==0||drag)return;
    suppressClick=false;
    try{tile.setPointerCapture(event.pointerId);}catch{return;}
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,active:false};
  };
  tile.onpointermove=event=>{
    if(drag?.id!==event.pointerId)return;
    if(!drag.active&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<6)return;
    drag.active=true;
    ghost.textContent=build.label;
    ghost.style.left=event.clientX+'px';
    ghost.style.top=event.clientY+'px';
    ghost.hidden=false;
  };
  tile.onpointerup=tile.onpointercancel=tile.onlostpointercapture=finish;
  const name=$('build-item-name');
  tile.onpointerenter=event=>{if(event.pointerType!=='touch')name.textContent=build.label;};
  tile.onpointerleave=()=>{name.textContent=selectedBuildName;};
  tile.onfocus=()=>{name.textContent=build.label;};
  tile.onblur=()=>{name.textContent=selectedBuildName;};
  tile.onclick=event=>{
    if(suppressClick&&event.detail){suppressClick=false;return;}
    suppressClick=false;
    if(event.detail&&selectedBuildTile!==tile){
      selectedBuildTile?.setAttribute('aria-pressed','false');
      selectedBuildTile=tile;
      selectedBuildName=build.label;
      tile.setAttribute('aria-pressed','true');
      name.textContent=build.label;
      return;
    }
    placingBuild=build;
    updateMapHint();
    $('minimap-control').focus();
    notice('Choose where to place '+build.label+' in the Valley or on the minimap.');
  };
}

function setBuildLibraryOpen(open){
  const library=$('build-library');
  if(library.hidden===!open)return;
  library.hidden=!open;
  $('valley-inspector').classList.toggle('library-open',open);
  $('open-builds').setAttribute('aria-expanded',String(open));
  syncPanelNavigation();
}

function setupBuildTools(){
  const library=$('build-library'), list=$('build-list'), reset=$('reset-dialog');
  const starterMode=$('starter-mode'), starterSummary=$('starter-summary'), starterLayout=$('starter-layout-list');
  starterMode.onchange=()=>{
    state.starterMode=starterMode.checked;
    checkpoint();
  };
  const renderStarters=()=>{
    starterSummary.textContent='Saved starter builds ('+state.starterLayout.length+')';
    const entries=state.starterLayout.map(placement=>{
      const row=element('li');
      const label=placement.label+' ('+placement.x.toFixed(1)+', '+placement.z.toFixed(1)+')';
      const remove=element('button','Remove from future Valleys');
      setControlIcon(remove,'delete');
      remove.type='button';
      remove.setAttribute('aria-label','Remove '+label+' from future Valleys');
      remove.onclick=()=>{
        state.starterLayout=state.starterLayout.filter(item=>item.id!==placement.id);
        checkpoint();
        renderStarters();
        starterSummary.focus();
        notice(placement.label+' removed from future Valleys.');
      };
      row.append(element('span',label),remove);
      return row;
    });
    starterLayout.replaceChildren(...(entries.length?entries:[element('li','No saved starter builds.')]));
  };
  const confirmation=$('reset-confirmation'), confirmReset=$('confirm-reset'),cancelReset=$('cancel-reset');
  const updateResetButton=()=>{confirmReset.disabled=resetting||!confirmation.validity.valid;};
  confirmation.oninput=updateResetButton;
  $('open-builds').disabled=false;
  $('open-reset').disabled=false;
  $('open-builds').onclick=()=>{
    if(!library.hidden){setBuildLibraryOpen(false);return;}
    clearInputs();
    selectedBuildTile=null;
    selectedBuildName='';
    $('build-item-name').textContent='';
    starterMode.checked=state.starterMode;
    renderStarters();
    list.replaceChildren(...buildings.map(build=>{
      const row=element('div');
      row.className='build-row';
      const place=element('button');
      place.type='button';
      place.className='build-tile';
      place.setAttribute('aria-label',build.label);
      place.setAttribute('aria-pressed','false');
      try{
        const thumbnail=view.buildingThumbnail(build);
        if(thumbnail)place.append(thumbnail);
        else place.textContent=build.label.slice(0,1);
      }catch{
        place.textContent=build.label.slice(0,1);
      }
      bindBuildTile(place,build);
      row.append(place);
      return row;
    }));
    setBuildLibraryOpen(true);
    $('build-heading').focus();
  };
  $('close-builds').onclick=()=>{
    setBuildLibraryOpen(false);
    $('open-builds').focus();
  };
  $('open-reset').onclick=()=>{
    setBuildLibraryOpen(false);
    const count=state.starterLayout.length;
    $('reset-starter-count').textContent=count?count+' saved starter '+(count===1?'build will':'builds will')+
      ' return as removable custom builds.':'The original Valley will return with an empty resident roster.';
    confirmation.value='';
    updateResetButton();
    $('reset-result').textContent='';
    reset.showModal();
  };
  cancelReset.onclick=()=>reset.close();
  reset.oncancel=event=>{if(resetting)event.preventDefault();};
  $('reset-form').onsubmit=async event=>{
    event.preventDefault();
    if(resetting||!reset.open||!confirmation.validity.valid)return;
    resetting=true;
    clearInputs();
    simulation.pauseDecisions();
    confirmation.disabled=cancelReset.disabled=true;
    updateResetButton();
    $('reset-result').textContent='Saving a fresh Valley…';
    try{
      await pendingDecision?.catch(()=>{});
      await saves.drain();
      if(leaving)return;
      await storage.write(resetValley(state),buildings,undefined,{replace:true});
      if(!leaving)window.location.reload();
    }catch{
      resetting=false;
      confirmation.disabled=cancelReset.disabled=false;
      updateResetButton();
      $('reset-result').textContent='Reset failed. Your current Valley is still saved.';
    }
  };
}

function setupBackups(){
  const dialog=$('backup-dialog'), file=$('backup-file');
  const picker=$('choose-backup'), filename=$('backup-filename');
  picker.onclick=()=>file.click();
  const confirmation=$('backup-confirmation'), preview=$('backup-preview'), result=$('backup-result');
  const restore=$('restore-backup'), close=$('close-backups'), download=$('export-backup');
  const retry=$('retry-backup-profiles');
  let backup, recoveryPending=true, recovering=false;
  const updateRestore=()=>{
    confirmation.disabled=!backup||resetting||recoveryPending;
    restore.disabled=confirmation.disabled||!confirmation.validity.valid;
  };
  const recover=async()=>{
    if(recovering)return;
    recovering=true;
    retry.disabled=true;
    try{
      const added=await finishBackupProfiles(storage,localStorage,departure.signal);
      recoveryPending=false;
      retry.hidden=true;
      result.textContent='';
      if(added!==null){
        const message='Valley backup restored. '+added+' character '+(added===1?'profile added.':'profiles added.');
        result.textContent=message;
        notice(message,true);
      }
    }catch{
      recoveryPending=true;
      retry.hidden=false;
      const message='Could not finish restoring the Character Library. Open Backups to retry.';
      result.textContent=message;
      notice(message,true);
    }finally{
      recovering=false;
      retry.disabled=false;
      updateRestore();
    }
  };
  retry.onclick=recover;
  $('open-backups').disabled=false;
  $('open-backups').onclick=()=>{
    setBuildLibraryOpen(false);
    clearInputs();
    file.value='';
    filename.textContent='';
    confirmation.value='';
    backup=null;
    preview.hidden=true;
    updateRestore();
    if(!recoveryPending)result.textContent='';
    dialog.showModal();
  };
  close.onclick=()=>dialog.close();
  dialog.oncancel=event=>{if(resetting)event.preventDefault();};
  download.onclick=async()=>{
    try{
      const pending=await storage.readPendingProfiles();
      if(!dialog.open||resetting)return;
      const profiles=readProfiles(localStorage);
      const ids=new Set(profiles.map(profile=>profile.id));
      const snapshot=createValleyBackup(state,buildings,[...profiles,...(pending??[]).filter(profile=>!ids.has(profile.id))]);
      const blob=new Blob([JSON.stringify(snapshot)],{type:'application/json'});
      const url=URL.createObjectURL(blob);
      const link=element('a');
      link.href=url;
      link.download='valley-backup-'+new Date(snapshot.exportedAt).toISOString().slice(0,19).replaceAll(':','-')+'Z.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      result.textContent='Backup download started.';
    }catch{result.textContent='Could not export the Valley and Character Library. Check browser storage and try again.';}
  };
  confirmation.oninput=updateRestore;
  file.onchange=async()=>{
    const picked=file.files[0];
    filename.textContent=picked?.name??'';
    backup=null;
    confirmation.value='';
    preview.hidden=true;
    updateRestore();
    if(!picked)return;
    result.textContent='Reading backup…';
    try{
      const contents=await picked.text();
      if(!dialog.open||file.files[0]!==picked)return;
      backup=parseValleyBackup(contents);
      const {world,profiles,exportedAt}=backup;
      $('backup-summary').textContent=[new Date(exportedAt).toLocaleString(),
        world.residents.length+' residents',world.grants.length+Number(world.campWellBuilt)+' placed builds',
        world.starterLayout.length+' starter builds',profiles.length+' character profiles'].join(' · ');
      preview.hidden=false;
      result.textContent=recoveryPending?'Finish the pending Character Library restore before restoring another backup.':'';
      updateRestore();
    }catch(error){
      if(dialog.open&&file.files[0]===picked)result.textContent=error.message;
    }
  };
  $('backup-form').onsubmit=async event=>{
    event.preventDefault();
    if(!dialog.open||!backup||resetting||recoveryPending||!confirmation.validity.valid)return;
    resetting=true;
    const {world,buildings:restoredBuilds,profiles}=backup;
    clearInputs();
    simulation.pauseDecisions();
    download.disabled=file.disabled=picker.disabled=close.disabled=true;
    updateRestore();
    result.textContent='Restoring backup…';
    try{
      await pendingDecision?.catch(()=>{});
      await saves.drain();
      if(leaving)return;
      await storage.write({...world,worldaQuota:state.worldaQuota},restoredBuilds,profiles,{replace:true});
    }catch{
      resetting=false;
      download.disabled=file.disabled=picker.disabled=close.disabled=false;
      updateRestore();
      result.textContent='Could not restore the backup. Your current Valley is still saved.';
      return;
    }
    if(!leaving)location.reload();
  };
  recover();
}

function roster(){
  const list=$('resident-list');
  const bindFollow=createResidentFollowGesture();
  $('resident-count').textContent=state.residents.length+' / '+maxResidents;
  $('add-resident').disabled=state.residents.length>=maxResidents;
  $('possess').disabled=!selected;
  const buttons=state.residents.map(actor=>{
    const button=element('button');
    const avatar=element('img'), name=element('span',actor.name);
    avatar.className='resident-avatar';
    avatar.alt='';
    avatar.decoding='async';
    avatar.loading='lazy';
    avatar.addEventListener('error',()=>{
      const fallback=valleyIcon('person');
      fallback.classList.add('resident-avatar');
      avatar.replaceWith(fallback);
    },{once:true});
    if(Object.hasOwn(residentPortraits,actor.character))avatar.src=residentPortraits[actor.character];
    else avatar.src=fieldPortrait;
    name.className='resident-name';
    button.append(avatar,name);
    button.type='button';
    button.title=actor.name+' · Double-click or double-tap to follow';
    button.dataset.residentId=actor.id;
    button.setAttribute('aria-pressed',String(actor===selected));
    const select=()=>{
      if(selected===actor)return;
      const controlling=Boolean(simulation.possessed);
      selected=actor;
      if(controlling)controlActor(actor.id);
      buildDetail();
      for(const residentButton of list.children){
        residentButton.setAttribute('aria-pressed',String(residentButton.dataset.residentId===actor.id));
      }
      updateJournal();
    };
    const follow=()=>{
      select();
      if(simulation.possessed)controlActor(null);
      focusCamera(actor);
    };
    button.onclick=select;
    bindFollow(button,follow);
    button.onkeydown=event=>{
      if(event.key!=='Enter'||selected!==actor)return;
      event.preventDefault();
      if(!event.repeat)follow();
    };
    return button;
  });
  list.replaceChildren(...(buttons.length?buttons:[element('p','Add a character from your library to see how they live in the Valley.')]));
}

function buildDetail(){
  const host=$('resident-detail');
  host.replaceChildren();
  if(!selected){detail=null;return;}
  const header=element('div'), name=element('strong',selected.name+' · '+selected.personality);
  header.className='actor-header';
  const wardrobe=element('select');
  wardrobe.setAttribute('aria-label','Change outfit');
  wardrobe.replaceChildren(...clothes.map(([value,label])=>new Option(label,value)));
  wardrobe.value=selected.outfitId??'starting';
  wardrobe.onchange=()=>{
    if(simulation.possessed!==selected.id||!atCamp(selected)){
      wardrobe.value=selected.outfitId??'starting';
      return;
    }
    const id=wardrobe.value;
    const outfit=id==='starting'?selected.starting:{clothing:restoreClothing(null,id),accessories:selected.starting.accessories};
    selected.outfitId=id;
    changeOutfit(state,selected,outfit);
    view.dress(selected);
    checkpoint();
  };
  header.append(name,wardrobe);
  const meters=element('div');
  meters.className='needs';
  const gauges={};
  for(const key of Object.keys(labels)){
    const label=element('label',labels[key]), meter=element('meter');
    meter.min=0;meter.max=100;
    label.append(meter);
    gauges[key]=meter;
    meters.append(label);
  }
  const action=element('p'), goals=element('p'), crafting=element('p'), relations=element('details'), profile=element('details');
  goals.className='relations';
  const relationList=element('div');
  relations.className='relations';
  relations.append(element('summary','Relationships'),relationList);
  profile.className='actor-description';
  profile.append(element('summary','Personality'),element('p',selected.description));
  host.append(header,action,goals,crafting,meters,relations,profile);
  detail={action,goals,crafting,gauges,relationList,wardrobe};
  updateDetail();
}

function updateRelationships(){
  const verified=(selected.advice??[]).filter(item=>item.outcome);
  const peers=state.residents.filter(peer=>peer!==selected&&
    (selected.relationships[peer.id]>0||verified.some(item=>item.adviser===peer.id)));
  const key=JSON.stringify([peers.map(peer=>[peer.id,selected.relationships[peer.id]]),verified.map(item=>item.id)]);
  if(key===detail.relationsKey)return;
  detail.relationsKey=key;
  const cards=peers.map(peer=>{
    const row=element('article');
    row.className='relation-card';
    const familiarity=selected.relationships[peer.id]??0;
    const helpful=verified.filter(item=>item.adviser===peer.id);
    const topics=Object.entries(relationshipTopics).filter(([topic])=>helpful.some(item=>item.topic===topic)).map(([,label])=>label);
    const stage=familiarity>=5?'Well acquainted':familiarity>=2?'Familiar':'Acquainted';
    row.append(element('strong',peer.name),element('p',stage+' · '+(topics.length?'Trusted for '+topics.join(', '):'No verified advice yet')));
    const latest=helpful.reduce((current,item)=>!current||item.outcome.at>=current.outcome.at?item:current,null);
    if(latest){
      const evidence=element('div');
      evidence.className='relation-evidence';
      const subject=latest.siteLabel??relationshipTopics[latest.topic];
      const transcript=journalIcon('transcript','Open advice from '+peer.name);
      transcript.onclick=()=>openJournalDetail({actor:selected.id,source:{kind:'conversations',id:latest.turnId??latest.id,conversationId:latest.conversationId}});
      const result=journalIcon('evidence','View outcome for '+subject);
      result.onclick=()=>openJournalDetail({actor:selected.id,label:'Outcome · '+subject,source:{kind:'events',...latest.outcome}});
      evidence.append(element('span',latest.outcome.text),transcript,result);
      row.append(evidence);
    }
    return row;
  });
  detail.relationList.replaceChildren(...(cards.length?cards:[element('p','Relationships appear after conversations or verified advice.')]));
}

function updateDetail(){
  if(!selected||!detail)return;
  const controlling=simulation.possessed===selected.id;
  const action=controlling&&!selected.restPose?'Player-controlled':simulation.action(selected);
  detail.action.textContent=action+' · Food: '+selected.food;
  const goal=selected.goal, step=goal?.steps[goal.index];
  const outcome=goal?'Goal · '+goal.label+' · Next: '+step.kind+' at '+step.site.label:
    selected.lastGoal?selected.lastGoal.result+' · '+selected.lastGoal.label:'';
  detail.goals.textContent=[outcome,selected.decisionSource].filter(Boolean).join(' · ');
  detail.goals.hidden=!detail.goals.textContent;
  const project=projectFor(state,selected), held=selected.craftMaterials;
  const carried=held?'Carrying '+held.wood+' wood · '+held.seeds+' seeds':'';
  const progress=project?'Berry Planter '+Math.round(100*project.work/totalWork)+'% · Site: '+
    project.materials.wood+'/'+planterRecipe.wood+' wood, '+project.materials.seeds+'/'+planterRecipe.seeds+' seeds':'';
  detail.crafting.hidden=!project&&!held?.wood&&!held?.seeds;
  detail.crafting.textContent=[progress,carried].filter(Boolean).join(' · ');
  for(const id of ['sleep-action','touch-sleep']){
    const button=$(id);
    const wake=controlling&&selected.task?.manualSleep;
    setControlIcon(button,wake?'wake':'sleep',wake?'Wake':'Sleep');
    button.disabled=controlling&&selected.restPose?.clip==='Get up';
  }
  for(const [key,meter] of Object.entries(detail.gauges))meter.value=selected.needs[key];
  updateRelationships();
  detail.wardrobe.hidden=!controlling||!atCamp(selected);
}

function setupDialogs(){
  const join=$('join-dialog'), location=$('location-dialog'), picker=$('profile-choice');
  let available=[];
  $('add-resident').onclick=()=>{
    try{
      available=readProfiles(localStorage).filter(profile=>!state.residents.some(actor=>actor.id===profile.id));
    }catch{available=[];}
    picker.replaceChildren(...available.map(profile=>new Option(profile.name+' · '+profile.personality,profile.id)));
    $('confirm-join').disabled=!available.length;
    $('join-note').textContent=available.length?'Each character arrives in their saved starting outfit.':'Create and save a character in the library first.';
    join.returnValue='';
    join.showModal();
  };
  join.onclose=()=>{
    if(join.returnValue!=='add')return;
    const actor=addResident(state,available.find(profile=>profile.id===picker.value));
    if(!actor)return;
    selected=actor;
    view.addResident(actor);
    if(simulation.possessed)controlActor(actor.id);
    else focusCamera(actor);
    buildDetail();roster();updateJournal();checkpoint();
  };
  const showLocation=()=>{
    $('latitude').value=state.location?.lat??'';
    $('longitude').value=state.location?.lon??'';
    $('location-result').textContent='';
    updateLocationWeather();
    location.showModal();
  };
  $('location').onclick=showLocation;
  $('skip-location').onclick=()=>location.close();
  $('locate').onclick=()=>{
    const result=$('location-result');
    if(!navigator.geolocation){result.textContent='Location access is unavailable. Enter coordinates instead.';return;}
    result.textContent='Finding your location…';
    navigator.geolocation.getCurrentPosition(({coords})=>{
      $('latitude').value=coords.latitude.toFixed(2);
      $('longitude').value=coords.longitude.toFixed(2);
      result.textContent='Approximate coordinates found.';
    },()=>{result.textContent='Could not determine your location. Enter coordinates instead.';},{timeout:10000,maximumAge:300000});
  };
  $('location-form').onsubmit=event=>{
    event.preventDefault();
    state.location={lat:Number($('latitude').value),lon:Number($('longitude').value)};
    state.weather=null;
    checkpoint();
    location.close();
    refreshWeather();
  };
  const audio=$('weather-sound');
  audio.onclick=async()=>{
    if(audio.getAttribute('aria-pressed')==='true'){
      weatherSound.disable();
      audio.setAttribute('aria-pressed','false');
      setControlIcon(audio,'mute','Weather sound off');
      return;
    }
    audio.disabled=true;
    try{
      if(!await weatherSound.enable())throw Error('Weather audio unavailable');
      audio.setAttribute('aria-pressed','true');
      setControlIcon(audio,'speaker','Weather sound on');
      weatherSound.update(climate,!paused&&!document.hidden);
    }catch{
      $('location-result').textContent='Weather sound could not start in this browser.';
    }finally{audio.disabled=false;}
  };
  if(!state.location)showLocation();
}

function syncPanelNavigation(){
  const building=!$('build-library').hidden, residents=compactPanel.matches&&compactPane==='residents';
  $('valley-inspector').dataset.compactPane=compactPane;
  $('show-residents').setAttribute('aria-pressed',String(!building&&residents));
  for(const entry of $('valley-journal-tabs').querySelectorAll('[data-panel]')){
    entry.setAttribute('aria-pressed',String(!building&&!residents&&entry.dataset.panel===panel));
  }
  updateJournal();
}

function installPanelNavigation(){
  const tabs=$('valley-journal-tabs'), residentButton=$('show-residents');
  const entries=[...tabs.querySelectorAll('[data-panel]')];
  const controls=[tabs,$('open-journal-history'),$('valley-panel-tools')];
  const place=mountPanelControls($('valley-panel-rail'),controls);
  function updateLayout(){
    const focused=document.activeElement;
    place(compactPanel.matches);
    syncPanelNavigation();
    if(focused&&!focused.hidden&&controls.some(control=>control.contains(focused)))focused.focus();
  }
  residentButton.onclick=()=>{
    compactPane='residents';
    if($('build-library').hidden)syncPanelNavigation();
    else setBuildLibraryOpen(false);
  };
  for(const entry of entries)entry.onclick=()=>{
    if(panel!==entry.dataset.panel)$('journal').scrollTop=0;
    panel=entry.dataset.panel;
    compactPane='journal';
    if($('build-library').hidden)syncPanelNavigation();
    else setBuildLibraryOpen(false);
  };
  compactPanel.addEventListener('change',updateLayout);
  updateLayout();
}

function installControls(){
  installPanelNavigation();
  updateTouchControls();
  touchLayout.addEventListener('change',()=>{
    clearInputs();
    touchRun=false;
    $('touch-run').setAttribute('aria-pressed','false');
    updateTouchControls();
  });
  $('overview').onclick=()=>focusCamera(null);
  $('possess').onclick=()=>controlActor(simulation.possessed?null:selected?.id);
  $('pause').onclick=()=>{
    paused=!paused;
    weatherSound.update(climate,!paused&&!document.hidden);
    $('pause').setAttribute('aria-pressed',String(paused));
    setControlIcon($('pause'),paused?'play':'pause',paused?'Resume':'Pause');
    if(paused){clearInputs();simulation.pauseDecisions();simulation.finishMovement();checkpoint();}
  };
  const interact=()=>{
    if(paused||simulation.possessed!==selected?.id)return;
    if(selected.restPose){notice('Wake up before interacting.');return;}
    if(simulation.playerAction(selected,climate)){checkpoint();updateJournal();}
    else notice('Move closer to a resident, resource, or the Wish Tree to interact.');
    updateDetail();
  };
  const sleep=()=>{
    if(paused||simulation.possessed!==selected?.id)return;
    if(simulation.toggleSleep(selected)){
      clearInputs();
      updateDetail();
      checkpoint();
    }else notice('Find a dry spot on shore to sleep.');
  };
  const dedicatedControl=target=>target.closest?.('input,select,textarea,[contenteditable],dialog,#minimap-control');
  window.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||dialogOpen())return;
    if(event.code==='Escape'&&placingBuild){
      placingBuild=null;
      updateMapHint();
      notice('Placement canceled.');
      return;
    }
    if(event.code==='Escape'&&!$('build-library').hidden){$('close-builds').click();return;}
    if(dedicatedControl(event.target))return;
    if(cameraKeys.has(event.code)){event.preventDefault();keys.add(event.code);return;}
    if((overview||simulation.possessed)&&movementKeys.has(event.code)){event.preventDefault();keys.add(event.code);}
    if(!simulation.possessed)return;
    if(!event.repeat&&event.code==='KeyE')interact();
    if(!event.repeat&&event.code==='KeyR')sleep();
    if(event.code==='Escape')controlActor(null);
  });
  window.addEventListener('keyup',event=>keys.delete(event.code));
  window.addEventListener('blur',clearInputs);
  document.addEventListener('focusin',event=>{if(dedicatedControl(event.target))clearInputs();});
  $('touch-action').onclick=interact;
  $('sleep-action').onclick=$('touch-sleep').onclick=sleep;
  $('touch-run').onclick=()=>{
    touchRun=!touchRun;
    $('touch-run').setAttribute('aria-pressed',String(touchRun));
  };
}

function minimap(){
  const canvas=$('minimap'), context=canvas.getContext('2d'), {width,height}=canvas;
  const button=$('minimap-control');
  const limit=worldSize/2-2;
  const clamp=value=>Math.max(-limit,Math.min(limit,value));
  const cursor={...camp};
  let showCursor=false;
  let dragOrigin,previewFrame=0;
  const background=context.createImageData(width,height);
  for(let y=0;y<height;y++){
    for(let x=0;x<width;x++){
      const wx=(x/width-.5)*worldSize,wz=(y/height-.5)*worldSize;
      const level=terrainHeight(wx,wz), wet=level<1;
      const i=(y*width+x)*4;
      background.data.set(wet?[68,107,111,255]:[86+level*.68,112+level*.35,65+level*.74,255],i);
    }
  }
  function draw(){
    context.putImageData(background,0,0);
    for(const item of [...simulation.places,...state.residents]){
      context.fillStyle=item===selected?'#fff3b5':item.name?'#eb9c68':item.id==='tree'?'#f3aeb1':'#bccd8b';
      context.beginPath();
      context.arc((item.x/worldSize+.5)*width,(item.z/worldSize+.5)*height,item.name?3:2,0,Math.PI*2);
      context.fill();
    }
    if(showCursor){
      context.strokeStyle='#fff3b5';
      context.beginPath();
      context.arc((cursor.x/worldSize+.5)*width,(cursor.z/worldSize+.5)*height,5,0,Math.PI*2);
      context.stroke();
    }
  }
  function moveCursor(point){
    cursor.x=clamp(point.x);
    cursor.z=clamp(point.z);
    showCursor=true;
  }
  function jumpCamera(){
    clearInputs();
    overview=true;
    $('overview-hint').hidden=false;
    view.jumpTo(cursor);
  }
  function fastTravel(){
    if(simulation.fastTravel(cursor)){
      focusCamera(selected,true);
      checkpoint();
    }else notice('Choose a spot on dry, walkable ground.');
  }
  const ignoreDragClick=bindMinimapDrag(button,event=>{
    dragOrigin??={cursor:{...cursor},showCursor,resident:simulation.possessed,placingBuild};
    moveCursor(pointOnMinimap(event.clientX,event.clientY));
    if(previewFrame)return;
    previewFrame=requestAnimationFrame(()=>{
      previewFrame=0;
      if(!dragOrigin.placingBuild&&!placingBuild&&!dragOrigin.resident&&!simulation.possessed)jumpCamera();
      draw();
    });
  },event=>{
    cancelAnimationFrame(previewFrame);
    previewFrame=0;
    const origin=dragOrigin??{cursor:{...cursor},showCursor,resident:simulation.possessed,placingBuild};
    dragOrigin=null;
    const point=event&&pointOnMinimap(event.clientX,event.clientY);
    if(!point||origin.placingBuild||placingBuild||origin.resident!==simulation.possessed||
      origin.resident&&Math.max(Math.abs(point.x),Math.abs(point.z))>worldSize/2){
      if(origin.resident||origin.placingBuild){
        Object.assign(cursor,origin.cursor);
        showCursor=origin.showCursor;
      }
      draw();
      return;
    }
    moveCursor(point);
    if(simulation.possessed)fastTravel();
    else jumpCamera();
    draw();
  });
  button.onkeydown=event=>{
    const directions={ArrowLeft:[-25,0],ArrowRight:[25,0],ArrowUp:[0,-25],ArrowDown:[0,25]};
    const change=directions[event.key];
    if(!change)return;
    event.preventDefault();
    event.stopPropagation();
    cursor.x=clamp(cursor.x+change[0]);
    cursor.z=clamp(cursor.z+change[1]);
    showCursor=true;
    draw();
  };
  button.onclick=event=>{
    if(ignoreDragClick(event))return;
    if(event.detail)moveCursor(pointOnMinimap(event.clientX,event.clientY));
    showCursor=true;
    if(placingBuild)buildAt(placingBuild,cursor);
    else if(simulation.possessed)fastTravel();
    else jumpCamera();
    draw();
  };
  return draw;
}

function startupFailure(status,message){
  if(leaving)return;
  notice(message,true);
  $('runtime-status').textContent=status;
  $('retry-valley').hidden=false;
  leaving=true;
  departure.abort();
}

async function readValleySave(){
  const store=await valleyStorage();
  const [saved,catalog]=await Promise.all([store.read(),store.readBuildings()]);
  return {store,saved,catalog};
}

async function launch(){
  let readTimeout;
  try{
    const timeout=new Promise((_,reject)=>{
      readTimeout=setTimeout(()=>reject(Error('Valley save read timed out')),10000);
    });
    const {store,saved,catalog}=await Promise.race([readValleySave(),timeout]);
    if(leaving)return false;
    storage=store;
    state=restoreValley(saved);
    buildings=catalog;
    initializeStarterLayout(state,buildings);
  }catch{
    startupFailure('Save unavailable','Could not open the Valley save. Check browser storage and try again.');
    return false;
  }finally{
    clearTimeout(readTimeout);
  }
  try{view=createValleyView($('scene'),actor=>notice('Could not load the 3D model for '+actor.name+'.'),()=>weatherSound.thunder());}
  catch{
    notice('3D view unavailable. The simulation is still available in the minimap and journal.',true);
    view={addResident(){},addSite(){},removeSite(){},setFocus(){},jumpTo(){},orbitBy(){},panBy(){},render(){},dress(){},setCrossings(){},
      pick:()=>'',placementPoint:()=>null,buildingThumbnail:()=>null,heading:()=>0};
  }
  climate=localClimate(state);
  simulation=new ValleySimulation(state,makeNavigator(bridgeCrossings(state)),null,residentAI?.retryAt);
  selected=state.residents[0];
  state.residents.forEach(actor=>view.addResident(actor));
  refreshBuildings();
  checkpoint();
  const inspection=$('inspection'),mapActions=$('map-actions');
  let actionTarget;
  const closeMapActions=()=>{
    actionTarget=null;
    mapActions.hidden=true;
  };
  const positionAt=(panel,x,y)=>{
    const bounds=panel.parentElement.getBoundingClientRect();
    panel.style.left=Math.max(8,Math.min(x-bounds.left+12,bounds.width-panel.offsetWidth-8))+'px';
    panel.style.top=Math.max(8,Math.min(y-bounds.top+12,bounds.height-panel.offsetHeight-8))+'px';
  };
  $('cancel-map-action').onclick=closeMapActions;
  $('remove-map-object').onclick=()=>{
    if(!actionTarget||resetting)return;
    const {siteId,label}=actionTarget;
    const construction=state.projects.some(project=>project.id===siteId);
    closeMapActions();
    if(!simulation.removeBuilding(siteId))return;
    view.removeSite(siteId);
    refreshBuildings();
    journalStamp='';
    updateJournal();
    checkpoint();
    notice(construction?'Project canceled. Materials returned to the builder.':
      siteId==='spring'?'Camp Well removed. Camp Spring restored.':label+' removed.');
  };
  document.addEventListener('pointerdown',event=>{
    if(!mapActions.contains(event.target))closeMapActions();
  });
  window.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!mapActions.hidden){
      event.preventDefault();
      closeMapActions();
    }
  },true);
  bindMapInspection($('scene'),view.pick,(target,x,y,double)=>{
    if(placingBuild&&Number.isFinite(x)){
      buildAt(placingBuild,view.placementPoint(x,y));
      return false;
    }
    const id=target?.siteId;
    const removable=simulation.isCustomBuild(id);
    const project=state.projects.find(item=>item.id===id);
    const planter=state.grants.find(item=>item.id===id&&item.type==='planter');
    const name=target?target.label+(project?' · '+Math.round(100*project.work/totalWork)+'% built':
      planter?((state.resources[id]??0)>state.elapsed?' · Growing':' · Ready to harvest'):
        removable?' · Custom build':''):'';
    if(double&&removable){
      actionTarget=target;
      setControlIcon($('remove-map-object'),'delete',project?'Cancel project':'Remove');
      $('map-action-name').textContent=name;
      mapActions.hidden=false;
      positionAt(mapActions,x,y);
      $('cancel-map-action').focus({preventScroll:true});
    }
    inspection.textContent=name;
    inspection.hidden=!target||!mapActions.hidden;
    if(!inspection.hidden)positionAt(inspection,x,y);
  });
  setupResidentAI();
  (hostedValley?Promise.resolve(publishedUpdates):request('updates').catch(()=>publishedUpdates)).then(updates=>{
    if(leaving||resetting||!applyWorldUpdates(state,updates))return;
    refreshBuildings();
    updateJournal();checkpoint();
  }).catch(()=>{});
  if(state.location)refreshWeather();
  if(new URLSearchParams(location.search).has('perf')&&view.stats)window.valleyPerformance=()=>view.stats();
  const drawMap=minimap();
  setupDialogs();setupBuildTools();setupBackups();setupJournalHistory();setupValleyName();installControls();buildDetail();roster();updateJournal();

  let last=0,lastUI=0,fpsSince=0,renderedFrames=0;
  const fpsLabel=$('world-fps');
  function frame(now){
    if(leaving)return;
    const dt=last?Math.min((now-last)/1000,.1):0;
    last=now;
    if(!document.hidden){
      fpsSince||=now;
      const cameraActive=!resetting&&!dialogOpen();
      if(cameraActive)view.orbitBy(lookInput(keys,lookStick.axis),dt);
      const movement=movementInput(keys,moveStick.axis,view.heading(),touchRun);
      if(cameraActive&&!simulation.possessed)view.panBy(movement,dt);
      if(!paused&&!resetting&&!$('reset-dialog').open)simulation.step(dt,climate,movement);
      if(view.render(paused||resetting?0:dt,state,simulation.poses,climate,selected,simulation.dialogue.speech()))renderedFrames++;
      if(now-lastUI>850){
        lastUI=now;
        if(paused||resetting)fpsLabel.textContent='FPS paused';
        else if(now>fpsSince&&view.stats)fpsLabel.textContent=Math.round(renderedFrames*1000/(now-fpsSince))+' FPS';
        fpsSince=now;
        renderedFrames=0;
        refreshCraftingModels();
        climate=localClimate(state);
        const calendar=valleyCalendar(state.beganAt,climate);
        $('world-date').textContent='Day '+calendar.number+' · '+calendar.date;
        $('world-time').textContent=climate.clock;
        $('world-time').title=climate.timezone;
        updateHeaderWeather();
        if($('location-dialog').open)updateLocationWeather();
        weatherSound.update(climate,!paused&&!resetting);
        const retryAt=residentAI?.retryAt();
        const aiStatus=retryAt?'AI rate limit · Next retry '+new Date(retryAt).toLocaleString('en',{
          month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',
        }):provider;
        $('runtime-status').textContent=aiStatus+' · '+saveStatus;
        updateDetail();updateJournal();drawMap();
        if(Date.now()-lastWeatherCheck>900000&&state.location)refreshWeather();
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  setInterval(()=>{if(!document.hidden&&!paused&&!$('reset-dialog').open)checkpoint();},4000);
  document.addEventListener('visibilitychange',()=>{
    if(leaving)return;
    last=0;
    fpsSince=renderedFrames=0;
    weatherSound.update(climate,!document.hidden&&!paused);
    clearInputs();
    if(document.hidden){simulation.pauseDecisions();simulation.finishMovement();checkpoint();}
  });
  return true;
}

installCompactControls();

document.querySelector('.library-link').addEventListener('click',event=>{
  if(!event.defaultPrevented&&event.button===0&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey)leaveValley();
});
$('retry-valley').onclick=()=>location.reload();
window.addEventListener('pagehide',leaveValley);
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});

runValleySession(navigator.locks,departure.signal,launch).then(result=>{
  if(result==='busy')startupFailure('Valley is busy','Another tab may still have the Valley open. Close it or wait for it to save, then retry.');
}).catch(error=>{
  console.error(error);
  startupFailure('Valley unavailable','Could not start the Valley. Try again.');
});
