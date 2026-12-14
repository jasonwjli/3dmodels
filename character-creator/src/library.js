import './mobile-touch.css';
import './style.css';
import './library.css';
import {characters} from './characters.js';
import {deleteProfile,readProfiles,saveProfile} from './profile-store.js';
import fieldPortrait from './portraits/624700b7.jpg?no-inline';
import athleticPortrait from './portraits/60171efe.jpg?no-inline';
import leanPortrait from './portraits/894b7e6b.jpg?no-inline';
import stockyPortrait from './portraits/97861c5c.jpg?no-inline';

const $=id=>document.getElementById(id);
const portraits={field:fieldPortrait,'60171efe':athleticPortrait,'894b7e6b':leanPortrait,'97861c5c':stockyPortrait};
const compactLibrary=matchMedia('(max-width:760px), (max-width:1050px) and (max-height:520px)');
const landscapeLibrary=matchMedia('(orientation:landscape)');
const library=$('library');
const heading=$('library-heading').parentElement;
const navigation=$('library-pages');
const editor=$('editor');
const grid=$('profile-cards');
const back=$('back-to-library');
const confirmDialog=$('profile-confirm');
const add=$('add-character');
let profiles=[];
let page=0;
let pageSize=0;
let columns=0;
let compact=false;
let editorModule;
let session=0;

function status(message){
  $('save-status').textContent=message;
}

function cardAction(label,name,icon,action){
  const button=document.createElement('button');
  button.type='button';
  button.title=label;
  button.setAttribute('aria-label',label+' '+name);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('class','ui-icon library-icon');
  svg.setAttribute('aria-hidden','true');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#icon-'+icon);
  svg.append(use);
  const text=document.createElement('span');
  text.className='library-button-label';
  text.textContent=label;
  button.append(svg,text);
  button.onclick=action;
  return button;
}

function profileCard(profile){
  const card=document.createElement('article');
  card.className='profile-card';
  const name=document.createElement('h3');
  name.textContent=name.title=profile.name;
  const model=document.createElement('p');
  const design=characters[profile.character]??characters.field;
  model.title=design.label;
  model.textContent=compact?design.label.split(' · ').slice(1).join(' · '):design.label;
  const personality=document.createElement('span');
  personality.className='personality-badge';
  personality.textContent=profile.personality;
  const actions=document.createElement('div');
  actions.className='profile-card-actions';
  const edit=cardAction('Edit',profile.name,'edit',()=>open(profile,edit));
  const remove=cardAction('Delete',profile.name,'delete',()=>removeProfile(profile));
  remove.className='delete-profile';
  actions.append(edit,remove);
  if(compact){
    const portrait=document.createElement('img');
    portrait.className='profile-portrait';
    portrait.alt='';
    portrait.decoding='async';
    portrait.src=portraits[profile.character]??portraits.field;
    const summary=document.createElement('div');
    summary.className='profile-summary';
    summary.append(name,model,personality);
    card.append(portrait,summary,actions);
  }else card.append(name,model,personality,actions);
  return card;
}

function render(){
  const size=pageSize||1;
  const pages=Math.max(1,Math.ceil(profiles.length/size));
  page=Math.min(page,pages-1);
  navigation.hidden=compact&&pages===1;
  navigation.style.visibility=pages>1?'visible':'hidden';
  $('library-prev').disabled=page===0;
  $('library-next').disabled=page+1===pages;
  $('library-page').textContent=(page+1)+' / '+pages;
  if(profiles.length){
    grid.replaceChildren(...profiles.slice(page*size,(page+1)*size).map(profileCard));
  }else{
    const empty=document.createElement('p');
    empty.className='library-empty';
    empty.textContent='No saved characters yet. Select Add character to create a profile.';
    grid.replaceChildren(empty);
  }
}

function resizeGrid(){
  const {clientWidth:width,clientHeight:height}=grid;
  if(!width||!height)return;
  const nextCompact=compactLibrary.matches;
  const nextColumns=nextCompact?(landscapeLibrary.matches&&width>=640?2:1):(width>=860?3:width>=340?2:1);
  let nextSize=nextColumns*(height>=350?2:1);
  if(nextCompact){
    const layout=getComputedStyle(library);
    const gap=parseFloat(getComputedStyle(grid).rowGap);
    const rowHeight=parseFloat(layout.getPropertyValue('--library-row-height'));
    const pagerHeight=parseFloat(layout.getPropertyValue('--library-pager-height'));
    const available=library.clientHeight-heading.offsetHeight-2*parseFloat(layout.rowGap);
    const rows=space=>Math.max(1,Math.floor((space+gap)/(rowHeight+gap)));
    const needsPager=profiles.length>nextColumns*rows(available);
    nextSize=nextColumns*rows(available-(needsPager?pagerHeight:0));
  }
  if(nextColumns===columns&&nextSize===pageSize&&nextCompact===compact)return false;
  page=Math.floor(page*Math.max(1,pageSize)/nextSize);
  columns=nextColumns;
  pageSize=nextSize;
  compact=nextCompact;
  grid.style.setProperty('--library-columns',columns);
  render();
  return true;
}

function confirmAction(title,body,action){
  $('confirm-title').textContent=title;
  $('confirm-text').textContent=body;
  $('confirm-action').textContent=action;
  confirmDialog.returnValue='';
  confirmDialog.showModal();
  return new Promise(resolve=>{
    confirmDialog.addEventListener('close',()=>resolve(confirmDialog.returnValue==='confirm'),{once:true});
  });
}

async function removeProfile(profile){
  const confirmed=await confirmAction('Delete profile?','Delete “'+profile.name+'” from this browser?','Delete profile');
  if(!confirmed)return;
  try{
    const storage=window.localStorage;
    profiles=deleteProfile(storage,profile.id);
    if(!resizeGrid())render();
    add.focus();
    status('Profile deleted');
  }catch{
    status('Could not delete profile');
  }
}

function showLibrary(message,focus=add){
  session++;
  editorModule?.closeEditor();
  editor.hidden=true;
  back.hidden=true;
  library.hidden=false;
  resizeGrid();
  status(message);
  (focus?.isConnected?focus:add).focus();
}

function persist(draft){
  try{
    const storage=window.localStorage;
    profiles=saveProfile(storage,draft);
  }catch(error){
    status(error.message==='This profile was deleted.'?error.message:'Could not save to this browser');
    return;
  }
  page=0;
  render();
  showLibrary('Profile saved');
}

let returnFocus=add;
async function open(profile,focus=add){
  const request=++session;
  returnFocus=focus;
  library.hidden=true;
  back.hidden=false;
  $('profile').inert=true;
  editor.hidden=false;
  $('stage-status').textContent='';
  back.focus();
  status('Opening editor…');
  try{
    editorModule??=await import('./main.js');
    if(request!==session)return;
    $('profile').inert=false;
    status('');
    editorModule.openEditor(profile,persist,confirmAction);
  }catch(error){
    if(request!==session)return;
    console.error('Could not open the character editor',error);
    showLibrary('Could not open the editor',returnFocus);
  }
}

back.onclick=async()=>{
  if(editorModule?.isEditorDirty()&&
    !(await confirmAction('Discard changes?','Changes to this profile will be lost.','Discard changes')))return;
  showLibrary('',returnFocus);
};
add.onclick=()=>open();
$('library-prev').onclick=()=>{page--;render();};
$('library-next').onclick=()=>{page++;render();};

try{
  profiles=readProfiles(window.localStorage);
}catch{
  status('Could not read saved profiles');
}
new ResizeObserver(resizeGrid).observe(grid);
compactLibrary.addEventListener('change',resizeGrid);
if(!resizeGrid())render();
if(new URLSearchParams(location.search).has('capture-thumbnails'))open();
