import countryData from "../data/market-countries.json";
import {aggregateCityDensity, type CityJob} from "./city-density";
import {cityCountries} from "./city-countries";
import {geographicCoverage} from "./geographic-cities";

export const MARKET_COUNTRIES = countryData.countries;
export type CountrySelection = "all" | string;
const codes = new Set(MARKET_COUNTRIES.map(c=>c.code));
// Endonyms appear in structured ATS fields (e.g. Recruitee "Nederland", Personio offices).
const aliases:Record<string,string[]> = {GB:["UK","Great Britain","Northern Ireland","Scotland","Royaume-Uni","Vereinigtes Königreich"],CZ:["Czech Republic","Česko","Česká republika","Tschechien"],GR:["Hellas","Ελλάδα","Griechenland"],NL:["The Netherlands","Nederland","Niederlande","Pays-Bas"],DE:["Deutschland","Allemagne","Alemania","Germania","Niemcy"],ES:["España","Espana","Spanien","Espagne","Spagna"],IT:["Italia","Italien","Italie"],AT:["Österreich","Oesterreich","Autriche"],BE:["België","Belgie","Belgique","Belgien"],PL:["Polska","Polen","Pologne"],SE:["Sverige","Schweden","Suède"],DK:["Danmark","Dänemark","Danemark"],FI:["Suomi","Finnland","Finlande"],FR:["Frankreich","Francia"],PT:["Portugal"],HU:["Magyarország","Ungarn"],HR:["Hrvatska","Kroatien"],RO:["România","Rumänien"],SI:["Slovenija","Slowenien"],SK:["Slovensko","Slowakei"],LU:["Lëtzebuerg","Luxemburg"],IE:["Éire","Irland","Irlande"],BG:["България","Bulgarien"],LT:["Lietuva","Litauen"],LV:["Latvija","Lettland"],EE:["Eesti","Estland"],CY:["Κύπρος","Zypern","Chypre"]};
const outside = ["United States","USA","US","Canada","Switzerland","Norway","Iceland","Liechtenstein","India","Brazil","Singapore","Japan","China","Hong Kong","Australia","New Zealand","Mexico","Philippines","Thailand","South Africa","Turkey","Türkiye","Russia","Ukraine","United Arab Emirates","UAE","Israel","Taiwan","South Korea","Korea","Vietnam","Indonesia","Malaysia","Pakistan","Bangladesh","Sri Lanka","Egypt","Morocco","Maroc","Tunisia","Nigeria","Kenya","Ghana","Argentina","Chile","Colombia","Peru","Uruguay","Costa Rica","Serbia","Bosnia and Herzegovina","Albania","North Macedonia","Montenegro","Moldova","Belarus","Armenia","Azerbaijan","Kazakhstan","Saudi Arabia","Qatar","Kuwait","Bahrain","Oman","Jordan","Lebanon","Schweiz","Suisse","Norge"];
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const word=(s:string)=>new RegExp(`(?<![\\p{L}])${escape(s)}(?![\\p{L}])`,"iu");
// Names may occur within a location clause. Two-letter codes require a whole delimited field.
const namedRules=MARKET_COUNTRIES.map(c=>({code:c.code,patterns:[c.country,...(aliases[c.code]??[])].map(word)}));
const outsideRules=outside.map(word);

export function locationCountries(location:string|null):{countries:string[];outside:boolean;uncertain:boolean} {
  const text=(location??"").normalize("NFKC").trim();
  if(!text)return{countries:[],outside:false,uncertain:true};
  const territoryText=text.replace(/\bNew Jersey\b/gi,"");
  if(/\b(?:Cayman Islands|Bermuda|Gibraltar|Isle of Man|Jersey|Guernsey|Falkland|Martinique|Guadeloupe|French Guiana|Polynesia|Reunion|Réunion|Greenland|Faroe Islands)\b/i.test(territoryText))return{countries:[],outside:false,uncertain:true};
  // Eligibility exclusions/requirements cannot be interpreted as allowed countries.
  if(/\b(?:except|excluding|outside|not eligible|not available|must (?:reside|live|be based)|visa sponsorship)\b/i.test(text))return{countries:[],outside:false,uncertain:true};
  const namedText=text.replace(/\bNorthern Ireland\b/gi,"United Kingdom");
  const clauses=namedText.split(/[;|/]|\b(?:or|and)\b/i).map(value=>({text:value,fields:value.split(/[,()\[\]]|\s[-–—]\s/).map(field=>field.trim().toUpperCase()),outside:outsideRules.some(pattern=>pattern.test(value))}));
  const matches=(row:typeof namedRules[number],clause:typeof clauses[number])=>row.patterns.some(pattern=>pattern.test(clause.text))||clause.fields.includes(row.code);
  // A country name can also be a city (e.g. Germany, Pennsylvania, US).
  // Mixed contradictory countries in one undivided clause need review, not guessing.
  const found=namedRules.filter(row=>clauses.some(clause=>!clause.outside&&matches(row,clause))).map(row=>row.code).sort();
  const isOutside=outsideRules.some(pattern=>pattern.test(text));
  if(!found.length&&clauses.some(clause=>clause.outside&&namedRules.some(row=>matches(row,clause))))return{countries:[],outside:false,uncertain:true};
  // Clauses with no country name fall back to the city gazetteer ("London", "Munich Hybrid").
  const cityResults=clauses.filter(clause=>!clause.outside&&!namedRules.some(row=>matches(row,clause))).map(clause=>cityCountries(clause.text));
  const countries=[...new Set([...found,...cityResults.flatMap(result=>result.countries).filter(code=>codes.has(code))])].sort();
  const outsideAny=isOutside||cityResults.some(result=>result.outside);
  return{countries,outside:outsideAny,uncertain:!countries.length&&!outsideAny};
}

/** Map-only geography: source/ranking APIs deliberately keep their existing contract. */
export function marketGeography(feed:Parameters<typeof aggregateCityDensity>[0],country:CountrySelection="all") {
  if(country!=="all"&&!codes.has(country))throw new Error("Country is outside the active UK+EU27 market");
  const original=aggregateCityDensity(feed),originalMap=geographicCoverage(original);
  const mappedCountry=new Map(originalMap.cities.flatMap(c=>c.jobs.map(j=>[j.job_id,c.reference.country] as const)));
  const all=[...original.cities.flatMap(c=>c.jobs),...Object.values(original.buckets).flat()];
  const eligible:CityJob[]=[],uncertain:CityJob[]=[],outOfScope:CityJob[]=[],countryCounts=new Map(MARKET_COUNTRIES.map(c=>[c.code,0]));
  let verifiedMarketTotal=0;
  for(const job of all){
    const proof=locationCountries(job.location),reference=mappedCountry.get(job.job_id);
    const countries=[...new Set([...proof.countries,...(reference&&codes.has(reference)?[reference]:[])])];
    if(countries.length){
      verifiedMarketTotal++;
      for(const code of countries)countryCounts.set(code,(countryCounts.get(code)??0)+1);
      if(country==="all"||countries.includes(country))eligible.push(job);
    }else if(proof.outside||(reference&&!codes.has(reference)))outOfScope.push(job);
    else uncertain.push(job);
  }
  const density=aggregateCityDensity({...feed,jobs:eligible}),geography=geographicCoverage(density);
  const mappedIds=new Set(geography.cities.flatMap(c=>c.jobs.map(j=>j.job_id)));
  const unmapped=eligible.filter(j=>!mappedIds.has(j.job_id));
  return {country,density,geography,eligible,unmapped,uncertain,outOfScope,countryCounts,
    verifiedMarketTotal,
    originalTotals:original.totals};
}
