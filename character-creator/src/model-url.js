import modelVersions from './model-versions.generated.json';

export function modelUrl(file,versioned=true){
  const version=modelVersions[file];
  if(versioned&&version&&import.meta.env.PROD)file=file.replace(/\.[^.]+$/,extension=>'.'+version+extension);
  const url=new URL(import.meta.env.BASE_URL+'models/'+file,document.baseURI);
  if(versioned&&version&&!import.meta.env.PROD)url.searchParams.set('v',version);
  return url;
}
