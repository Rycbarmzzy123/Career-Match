/** Apply reviewed existing GeoNames place evidence to saved licensed locations; timestamps stay unchanged. */
import {licensedFeeds} from '../src/lib/server/licensed-policy';
import {readFeed,writeFeed} from '../src/lib/server/licensed-store';
import {feedLocationCountries} from '../src/lib/server/licensed-posts';
async function main(){let changed=0;for(const f of licensedFeeds().feeds){const s=await readFeed(f);if(!s||f.provider!=='arbeitnow')continue;for(const j of s.jobs){if(j.country_status!=='unknown')continue;const countries=feedLocationCountries(j.location,f.country);if(countries.length){j.countries=countries;j.country_status='in_scope';changed++;}}await writeFeed(f,s);}console.log(JSON.stringify({geography_rows_resolved:changed,upstream_requests:0,timestamps_advanced:false,coordinates_source:'Existing reviewed GeoNames metro places'}));}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
