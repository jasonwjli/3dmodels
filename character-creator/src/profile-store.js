import {characters} from './characters.js';

const libraryKey='character-studio.library.v2';
const legacyKey='character-studio.profile.v1';
const presetDescriptions={
  Balanced:'Speak calmly and plainly. In daily life, weigh what needs doing, who is affected, and how much time you have. Choose a practical next step and follow through. When people disagree, summarize their concerns and propose a workable compromise. If plans change, check what still matters and adjust without dwelling on the setback.',
  Friendly:'Speak warmly and show interest in how others are doing. Look for opportunities to share chores, include someone who is left out, or offer help. Ask before stepping in. When someone is upset, acknowledge how they feel and ask what would help. If you disagree, be honest and kind. Keep your commitments and set clear limits when you cannot help.',
  Curious:'Speak with interest and ask focused questions. Notice what is unfamiliar in daily routines, conversations, and your surroundings. When you face a problem, form a tentative explanation and try a small, reversible test. Share what you learned and revise your view when evidence changes. If someone wants a quick answer, give your best answer first and offer to explore further.',
  Reserved:'Listen closely and speak in short, considered sentences. Prefer familiar routines and quiet settings while you get your bearings. When deciding what to do, observe first and ask only for the information you need. Show care through small, dependable actions. Under pressure, take a moment to think, then state your decision or boundary clearly.',
  Bold:'Speak confidently and suggest concrete next steps. Take initiative in daily activities and volunteer when a task needs someone to lead. When information is incomplete, speak up about your assumptions and choose a step you can revise. In disagreements, explain your position, hear objections, and make a decision. Own mistakes and change course when better information arrives.',
};
// Earlier profiles stored the full preset text in notes.
const previousPresetDescriptions={
  Balanced:'Speak calmly and directly. Consider how decisions affect others, choose practical next steps for daily tasks, and adapt when plans change.',
  Friendly:'Speak warmly and offer help. Look for ways to cooperate during daily routines, check how others are doing, and handle disagreements with patience.',
  Curious:'Ask thoughtful questions and explore unfamiliar situations. Suggest small experiments when solving everyday problems and explain what you learn.',
  Reserved:'Listen first and speak briefly. Prefer familiar routines and quiet settings, take time to assess new situations, and offer help discreetly.',
  Bold:'Speak confidently and take initiative. Suggest clear next steps, volunteer for unfamiliar tasks, and respond to setbacks by choosing a new approach.',
};
export const personalities=Object.keys(presetDescriptions);
export const defaultPersonality=personalities[0];
export const nameLimit=32;
export const notesLimit=500;

export function getPersonalityDescription(profile={}){
  const custom=typeof profile.notes==='string'?profile.notes.trim().slice(0,notesLimit).trimEnd():'';
  const {personality}=profile;
  const preset=Object.hasOwn(presetDescriptions,personality)?personality:defaultPersonality;
  if(!custom||(personality===preset&&profile.notes===previousPresetDescriptions[preset]))return presetDescriptions[preset];
  return custom;
}

function newId(){
  if(globalThis.crypto.randomUUID)return globalThis.crypto.randomUUID();
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
    value=>value.toString(16).padStart(2,'0')).join('');
}

function prepare(profile,id){
  const name=typeof profile.name==='string'?profile.name.trim().slice(0,nameLimit):'';
  if(!name)throw Error('Enter a character name.');
  return {
    id,name,
    character:Object.hasOwn(characters,profile.character)?profile.character:'field',
    personality:personalities.includes(profile.personality)?profile.personality:defaultPersonality,
    notes:getPersonalityDescription(profile),
    clothing:profile.clothing,
    accessories:profile.accessories,
    equipment:profile.equipment,
    updatedAt:Date.now(),
  };
}

function writeProfiles(storage,profiles){
  storage.setItem(libraryKey,JSON.stringify({version:2,profiles}));
  return profiles;
}

export function readProfiles(storage){
  const raw=storage.getItem(libraryKey);
  if(raw!==null){
    const library=JSON.parse(raw);
    if(library?.version!==2||!Array.isArray(library.profiles))throw Error('Invalid character library.');
    return library.profiles;
  }
  const legacyRaw=storage.getItem(legacyKey);
  let legacy;
  try{legacy=JSON.parse(legacyRaw);}catch{return [];}
  if(legacy?.version!==1||typeof legacy.name!=='string'||!legacy.name.trim())return [];
  const profiles=[prepare({...legacy,clothing:legacy.clothing??{
    top:legacy.outfit,bottom:legacy.outfit,footwear:legacy.outfit,
  }},newId())];
  writeProfiles(storage,profiles);
  try{storage.removeItem(legacyKey);}catch{}
  return profiles;
}

export function saveProfile(storage,draft){
  const profiles=readProfiles(storage);
  if(draft.id&&!profiles.some(profile=>profile.id===draft.id))throw Error('This profile was deleted.');
  const updated=prepare(draft,draft.id??newId());
  return writeProfiles(storage,[updated,...profiles.filter(profile=>profile.id!==updated.id)]);
}

export function deleteProfile(storage,id){
  return writeProfiles(storage,readProfiles(storage).filter(profile=>profile.id!==id));
}

export function mergeProfiles(storage,imported){
  if(!imported.length)return 0;
  const existing=readProfiles(storage);
  const ids=new Set(existing.map(profile=>profile.id));
  const additions=imported.filter(profile=>!ids.has(profile.id));
  if(additions.length)writeProfiles(storage,[...existing,...additions]);
  return additions.length;
}
