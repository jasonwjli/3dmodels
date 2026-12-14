export async function fetchValleyWeather(latitude,longitude){
  const endpoint=new URL('https://api.open-meteo.com/v1/forecast');
  endpoint.search=new URLSearchParams({
    latitude,longitude,timezone:'auto',forecast_days:'1',
    current:'temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day',
    daily:'sunrise,sunset',
  });
  const response=await fetch(endpoint,{signal:AbortSignal.timeout(6500)});
  if(!response.ok)throw Error('Weather provider unavailable');
  const data=await response.json();
  if(!data.current||!data.timezone)throw Error('Weather data missing');
  return {...data.current,timezone:data.timezone,sunrise:data.daily?.sunrise?.[0],
    sunset:data.daily?.sunset?.[0],fetchedAt:Date.now()};
}
