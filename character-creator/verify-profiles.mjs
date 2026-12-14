import assert from 'node:assert/strict';
import {deleteProfile,getPersonalityDescription,notesLimit,personalities,readProfiles,saveProfile} from './src/profile-store.js';

const libraryKey='character-studio.library.v2';
const oldKey='character-studio.profile.v1';
const values=new Map();
let writable=true;
const storage={
  getItem:key=>values.get(key)??null,
  setItem(key,value){
    if(!writable)throw new Error('Storage full');
    values.set(key,value);
  },
  removeItem:key=>values.delete(key),
};

assert.deepEqual(readProfiles(storage),[]);
assert.deepEqual(personalities,['Balanced','Friendly','Curious','Reserved','Bold']);
const presetDescriptions=personalities.map(personality=>getPersonalityDescription({personality}));
const previousDescriptions=[
  'Speak calmly and directly. Consider how decisions affect others, choose practical next steps for daily tasks, and adapt when plans change.',
  'Speak warmly and offer help. Look for ways to cooperate during daily routines, check how others are doing, and handle disagreements with patience.',
  'Ask thoughtful questions and explore unfamiliar situations. Suggest small experiments when solving everyday problems and explain what you learn.',
  'Listen first and speak briefly. Prefer familiar routines and quiet settings, take time to assess new situations, and offer help discreetly.',
  'Speak confidently and take initiative. Suggest clear next steps, volunteer for unfamiliar tasks, and respond to setbacks by choosing a new approach.',
];
assert.equal(new Set(presetDescriptions).size,personalities.length);
for(const [index,personality] of personalities.entries()){
  const text=presetDescriptions[index];
  assert.ok(text.length>0&&text.length<=notesLimit);
  assert.equal(getPersonalityDescription({personality,notes:'  \n  '}),text);
  const previous=previousDescriptions[index];
  assert.notEqual(text,previous);
  assert.equal(getPersonalityDescription({personality,notes:previous}),text);
  const edited=previous+' Speak in short sentences.';
  assert.equal(getPersonalityDescription({personality,notes:edited}),edited);
}
assert.equal(getPersonalityDescription({personality:'unknown'}),presetDescriptions[0]);
assert.equal(getPersonalityDescription({personality:'Friendly',notes:previousDescriptions[0]}),previousDescriptions[0]);
const oldProfiles=[
  {id:'old-blank',name:'Ari',personality:'Reserved',notes:''},
  {id:'old-custom',name:'Lin',personality:'Bold',notes:'Pauses before giving advice.'},
  {id:'old-preset',name:'Kai',personality:'Curious',notes:previousDescriptions[2]},
];
const oldLibrary=JSON.stringify({version:2,profiles:oldProfiles});
storage.setItem(libraryKey,oldLibrary);
assert.deepEqual(readProfiles(storage).map(getPersonalityDescription),[presetDescriptions[3],oldProfiles[1].notes,presetDescriptions[2]]);
assert.equal(storage.getItem(libraryKey),oldLibrary);
saveProfile(storage,oldProfiles[2]);
assert.equal(readProfiles(storage)[0].notes,presetDescriptions[2]);
assert.equal(readProfiles(storage).find(profile=>profile.id==='old-custom').notes,oldProfiles[1].notes);
storage.removeItem(libraryKey);
const legacy={
  version:1,name:'Mira',character:'894b7e6b',outfit:'party',
  accessories:{hat:'cap'},equipment:{pack:true,weapon:null},
};
storage.setItem(oldKey,JSON.stringify(legacy));
writable=false;
assert.throws(()=>readProfiles(storage),/Storage full/);
assert.ok(storage.getItem(oldKey));
assert.equal(storage.getItem(libraryKey),null);
writable=true;
const [migrated]=readProfiles(storage);
assert.equal(migrated.name,legacy.name);
assert.equal(migrated.character,legacy.character);
assert.equal(migrated.personality,'Balanced');
assert.equal(migrated.notes,presetDescriptions[0]);
assert.deepEqual(migrated.clothing,{top:'party',bottom:'party',footwear:'party'});
assert.deepEqual(migrated.accessories,legacy.accessories);
assert.deepEqual(migrated.equipment,legacy.equipment);
assert.equal(storage.getItem(oldKey),null);
assert.deepEqual(readProfiles(storage),[migrated]);

const draft={
  name:' Mira ',character:'60171efe',personality:'Curious',notes:' Leads with questions. ',
  clothing:{top:'jacket',bottom:'trail',footwear:'trail'},accessories:{belt:'black'},
  equipment:{pack:true,weapon:'Pistol'},
};
const [added,existing]=saveProfile(storage,draft);
assert.notEqual(added.id,existing.id);
assert.equal(added.name,existing.name);
assert.equal(added.personality,draft.personality);
assert.equal(added.notes,'Leads with questions.');
assert.equal(getPersonalityDescription(readProfiles(storage)[0]),'Leads with questions.');
assert.deepEqual(added.clothing,draft.clothing);
assert.deepEqual(added.accessories,draft.accessories);
assert.deepEqual(added.equipment,draft.equipment);

const updatedDraft={...migrated,name:'C'.repeat(33),notes:'n'.repeat(501),personality:'Reserved'};
writable=false;
assert.throws(()=>saveProfile(storage,updatedDraft),/Storage full/);
assert.throws(()=>deleteProfile(storage,added.id),/Storage full/);
assert.deepEqual(readProfiles(storage),[added,migrated]);
writable=true;
const [updated]=saveProfile(storage,updatedDraft);
assert.equal(updated.id,migrated.id);
assert.equal(updated.name.length,32);
assert.equal(updated.notes.length,500);
assert.equal(updated.personality,'Reserved');
assert.deepEqual(readProfiles(storage),[updated,added]);
assert.throws(()=>saveProfile(storage,{name:' '}),/Enter a character name/);
const [reset]=saveProfile(storage,{...updated,notes:''});
assert.equal(reset.notes,presetDescriptions[3]);
assert.deepEqual(deleteProfile(storage,reset.id),[added]);
assert.throws(()=>saveProfile(storage,reset),/This profile was deleted/);
assert.deepEqual(deleteProfile(storage,added.id),[]);
storage.setItem(oldKey,JSON.stringify(legacy));
assert.deepEqual(readProfiles(storage),[]);
console.log('Profile creation, editing, deletion, persistence, migration, failed writes, and personality descriptions passed.');
