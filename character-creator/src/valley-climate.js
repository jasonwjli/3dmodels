function localParts(date,timezone){
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA',{
    timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  }).formatToParts(date).filter(part=>part.type!=='literal').map(({type,value})=>[type,value]));
}

const hours=time=>{
  const [h,m]=time.slice(11,16).split(':').map(Number);
  return h+m/60;
};
const ratio=(value)=>Math.min(1,Math.max(0,value));
const synodicMonth=29.53058867*86400000;
const newMoonEpoch=Date.UTC(2000,0,6,18,14);
const cycle=(value)=>((value%1)+1)%1;
const calendarDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});

export function valleyCalendar(beganAt,climate){
  const initial=localParts(new Date(beganAt),climate.timezone);
  const start=Date.parse(initial.year+'-'+initial.month+'-'+initial.day+'T00:00:00Z');
  const today=Date.parse(climate.day+'T00:00:00Z');
  return {number:Math.max(1,1+(today-start)/86400000),date:calendarDate.format(today)};
}

export function localClimate(state,date=new Date()){
  const weather=state.weather;
  const timezone=weather?.timezone??Intl.DateTimeFormat().resolvedOptions().timeZone;
  const parts=localParts(date,timezone);
  const day=parts.year+'-'+parts.month+'-'+parts.day;
  const hour=Number(parts.hour)+Number(parts.minute)/60;
  const offset=(state.location?.lat??0)<0?6:0;
  const season=['Winter','Spring','Summer','Fall'][Math.floor(((Number(parts.month)+offset)%12)/3)];
  const sunrise=weather?.sunrise?.startsWith(day)?hours(weather.sunrise):6.5;
  const sunset=weather?.sunset?.startsWith(day)?hours(weather.sunset):18.5;
  const polar=weather?.time?.startsWith(day)&&((state.location?.lat??0)>66.5||(state.location?.lat??0)<-66.5)&&
    !weather?.sunrise?.startsWith(day);
  const light=polar?Number(weather.is_day):Math.min(ratio((hour-sunrise+.55)/1.1),ratio((sunset-hour+.55)/1.1));
  const temperature=weather?.temperature_2m??({Winter:4,Spring:15,Summer:25,Fall:14}[season]);
  const conditions=valleyWeather(weather,temperature);
  return {day,clock:parts.hour+':'+parts.minute,hour,season,light,night:light<.25,
    sunrise,sunset,polarDay:polar?Boolean(weather.is_day):undefined,latitude:state.location?.lat??0,
    moonPhase:cycle((date.getTime()-newMoonEpoch)/synodicMonth),
    ...conditions,temperature,timezone,cloud:weather?.cloud_cover??25};
}

export function valleyWeather(weather,temperature){
  const code=weather?.weather_code;
  const storm=[95,96,99].includes(code), fog=[45,48].includes(code), hail=[96,99].includes(code);
  const snowCode=[71,73,75,77,85,86].includes(code);
  const wetCode=Number.isFinite(code)&&code>=51;
  const reportedRate=(weather?.precipitation??0)*3600/Math.max(1,weather?.interval??900);
  const rain=reportedRate>.12||wetCode;
  const snow=snowCode||rain&&!storm&&temperature<=0&&!(code>=56&&code<=67);
  const freezing=[56,57,66,67].includes(code), showers=[80,81,82].includes(code);
  const precipitation=rain?Math.max(reportedRate,storm?3:code===65||code===82||code===75?4:.3):0;
  const wind=Math.max(0,weather?.wind_speed_10m??0), gusts=Math.max(wind,weather?.wind_gusts_10m??wind);
  const bearing=(weather?.wind_direction_10m??270)*Math.PI/180;
  const label=storm?hail?'Thunderstorm with hail':'Thunderstorm':fog?'Fog':snow?'Snow':
    freezing?'Freezing precipitation':showers?'Rain showers':rain?[51,53,55].includes(code)||!wetCode&&precipitation<1?'Drizzle':'Rain':
      gusts>=30?'Windy':code>=3?'Overcast':code===2?'Partly cloudy':code===1?'Mostly clear':'Clear';
  return {label,rain,snow,storm,fog,hail,precipitation,wind,gusts,windX:-Math.sin(bearing),windZ:Math.cos(bearing)};
}

export function valleyWeatherIcon(climate){
  if(climate.storm)return 'storm';
  if(climate.fog)return 'fog';
  if(climate.snow)return 'snow';
  if(climate.rain)return 'rain';
  if(climate.cloud>=65||climate.label==='Overcast'||climate.label==='Partly cloudy')return 'cloud';
  if(climate.gusts>=30)return 'wind';
  return climate.night?'sleep':'wake';
}

export function valleySkyCycle(climate){
  const {hour,sunrise=6.5,sunset=18.5,latitude=0,moonPhase=.5,polarDay,light}=climate;
  const daySpan=Math.max(1,sunset-sunrise), nightSpan=24-daySpan;
  const sinceDawn=((hour-sunrise)%24+24)%24;
  const arc=sinceDawn<=daySpan?Math.PI*sinceDawn/daySpan:Math.PI*(1+(sinceDawn-daySpan)/Math.max(1,nightSpan));
  const tilt=Math.min(.8,Math.max(-.8,latitude/95));
  const sun=[Math.cos(arc),polarDay==null?Math.sin(arc):polarDay ? .44 : -.52,Math.sin(arc)*tilt];
  const moonArc=(hour-(sunrise+sunset)/2)*Math.PI/12-moonPhase*2*Math.PI;
  const moon=[-Math.sin(moonArc),Math.cos(moonArc)*.85,Math.cos(moonArc)*tilt+.17];
  const clear=(1-ratio((climate.cloud??25)/100))**1.35*(climate.rain?.12:1);
  const edge=Math.min(sinceDawn,24-sinceDawn,Math.abs(sinceDawn-daySpan));
  const twilight=polarDay==null?ratio(1-edge/1.6):0;
  return {sun,moon,clear,moonPhase,twilight,stars:clear*ratio((.33-light)/.33)};
}
