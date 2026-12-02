import {readFileSync} from 'node:fs';
const settings=JSON.parse(readFileSync(new URL('../analytics-settings.json',import.meta.url),'utf8'));
export function editorialAnalyticsConfig(env=process.env){
 const googleMeasurementId=String(env.GA4_MEASUREMENT_ID||settings.googleMeasurementId||'').trim();
 const yandexCounterId=String(env.YANDEX_METRIKA_ID||settings.yandexCounterId||'').trim();
 if(!/^G-[A-Z0-9]{4,20}$/.test(googleMeasurementId)||!/^\d{5,12}$/.test(yandexCounterId))throw Error('Invalid public analytics identifiers');
 return {enabled:env.NODE_ENV==='production',googleMeasurementId,yandexCounterId};
}
