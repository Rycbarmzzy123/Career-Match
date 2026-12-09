/**
 * Builds src/data/metro-places-v1.json from a local GeoNames cities1000.txt (CC BY 4.0) for the
 * three invited-test metros. Offline: no network. Re-run after a new GeoNames download.
 *
 * Usage: tsx scripts/build-metro-places.ts <path/to/cities1000.txt> [sha256-of-zip]
 */
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";

type Metro={id:string;country:string;bbox:[number,number,number,number];admin1:Record<string,string[]>};
// Bounding boxes are the extracted basemap extents (scripts/extract notes in maps-data/README.md).
export const METROS:Metro[]=[
  {id:"manchester",country:"GB",bbox:[-2.80,53.20,-1.70,53.75],admin1:{ENG:["England"]}},
  {id:"helsinki",country:"FI",bbox:[24.30,59.95,25.55,60.55],admin1:{"18":["Uusimaa","Nyland"]}},
  {id:"rhein-neckar",country:"DE",bbox:[7.95,49.15,8.95,49.80],admin1:{"01":["Baden-Württemberg","Baden-Wuerttemberg","Baden"],"08":["Rheinland-Pfalz","Rhineland-Palatinate"],"05":["Hessen","Hesse"]}},
  // Added 12 Nov 2026 (owner request). Basemap: maps-data/london.pmtiles.
  {id:"london",country:"GB",bbox:[-0.56,51.25,0.38,51.73],admin1:{ENG:["England"]}},
];
/** Districts that GeoNames cities1000 does not list, folded into the town they belong to. */
const DISTRICT_PARENT:Record<string,Record<string,string>>={
  manchester:{"Worsley":"Salford","MediaCityUK":"Salford","MediaCity":"Salford","Salford Quays":"Salford","Didsbury":"Manchester","Chorlton":"Manchester","Wythenshawe":"Manchester","Manchester Airport":"Manchester","Trafford Park":"Stretford","Old Trafford":"Stretford"},
  helsinki:{"Otaniemi":"Espoo","Keilaniemi":"Espoo","Tapiola":"Espoo","Leppävaara":"Espoo","Matinkylä":"Espoo","Niittykumpu":"Espoo","Aviapolis":"Vantaa","Tikkurila":"Vantaa","Helsinki-Vantaa Airport":"Vantaa","Pasila":"Helsinki","Ruoholahti":"Helsinki","Kalasatama":"Helsinki","Vallila":"Helsinki","Sörnäinen":"Helsinki","Kamppi":"Helsinki","Ruskeasuo":"Helsinki","Vuosaari":"Helsinki","Herttoniemi":"Helsinki","Pitäjänmäki":"Helsinki"},
  "rhein-neckar":{},
  // Central London districts used in job posts. Names shared with places elsewhere in the UK
  // (Waterloo, Victoria, Soho, Vauxhall, Kensington, Docklands) are deliberately left out.
  london:Object.fromEntries(["City of London","Canary Wharf","Shoreditch","King's Cross","Kings Cross","Mayfair","Holborn","Farringdon","Liverpool Street","Paddington","Old Street","Clerkenwell","Moorgate","Aldgate","Covent Garden","Fitzrovia","Marylebone","Bankside","South Bank","London Bridge","White City","Nine Elms","Euston","St Pancras","Bloomsbury","Spitalfields","Whitechapel","Canada Water","Battersea","Hammersmith"].map(d=>[d,"London"])),
};
/** Region-wide labels: in the metro, but no single point. */
const AREA_LABELS:Record<string,string[]>={
  // Boroughs are administrative areas, not points (Trafford, Tameside).
  manchester:["Greater Manchester","Trafford","Tameside"],
  helsinki:["Uusimaa","Nyland","Helsinki capital region","Capital Region"],
  "rhein-neckar":["Rhein-Neckar","Rhein-Neckar-Kreis","Metropolregion Rhein-Neckar","Rhine-Neckar"],
  london:["Greater London","London Area","Greater London Area"],
};
export const fold=(s:string)=>s.normalize("NFKD").replace(/\p{M}/gu,"").normalize("NFKC").toLowerCase().replace(/ß/g,"ss").replace(/\s+/g," ").trim();
// Latin-script names only; drop airport/station codes such as "MAN", "HEL", "MHG" (all caps, <= 4 letters).
const latin=(s:string)=>/^[\p{Script=Latin}\d\s.'’()\-]+$/u.test(s)&&s.length<=40&&!/^[A-Z]{2,4}$/.test(s);

function main(){
  const [file,zipSha]=process.argv.slice(2);
  if(!file)throw new Error("Pass the path to cities1000.txt");
  const rows=readFileSync(file,"utf8").split("\n").filter(Boolean).map(l=>l.split("\t"));
  // GeoNames geoname table columns (readme.txt): 0 id,1 name,2 asciiname,3 alternatenames,4 lat,5 lon,6 class,7 code,8 country,10 admin1,14 population
  const P=rows.filter(r=>r[6]==="P").map(r=>({id:r[0],name:r[1],ascii:r[2],alt:(r[3]||"").split(",").filter(Boolean),lat:Number(r[4]),lon:Number(r[5]),country:r[8],admin1:r[10],pop:Number(r[14])||0}));
  const byCountryName=new Map<string,typeof P>();
  for(const p of P)for(const n of new Set([p.name,p.ascii].map(fold))){const k=p.country+"|"+n;(byCountryName.get(k)??byCountryName.set(k,[]).get(k)!).push(p);}
  const out:any[]=[];const report:any={};
  for(const m of METROS){
    const [w,s,e,n]=m.bbox,inside=P.filter(p=>p.country===m.country&&p.lon>=w&&p.lon<=e&&p.lat>=s&&p.lat<=n);
    const insideIds=new Set(inside.map(p=>p.id));
    const places=inside.sort((a,b)=>b.pop-a.pop).map(p=>{
      const all=[...new Set([p.name,p.ascii,...p.alt.filter(latin)])].slice(0,12);
      // Per name: ambiguous if a same-named place outside the metro in the same country is at least 1/5 as large,
      // or another place inside the metro carries the same name (e.g. two villages called "Hale").
      const names=all.map(n=>{const k=fold(n),same=byCountryName.get(m.country+"|"+k)??[];
        const outside=same.filter(o=>!insideIds.has(o.id)&&o.pop*5>=p.pop),twin=same.filter(o=>insideIds.has(o.id)&&o.id!==p.id);
        return{n,ambiguous:outside.length>0||twin.length>0};});
      return{id:p.id,name:p.name,names:names.filter(x=>!x.ambiguous).map(x=>x.n),ambiguous_names:names.filter(x=>x.ambiguous).map(x=>x.n),qualifiers:m.admin1[p.admin1]??[],lat:Number(p.lat.toFixed(5)),lon:Number(p.lon.toFixed(5)),population:p.pop,admin1:p.admin1};
    });
    // Resolve district parents against the GeoNames places of this metro.
    const districts=Object.entries(DISTRICT_PARENT[m.id]).map(([district,parent])=>{const target=places.find(p=>fold(p.name)===fold(parent));return{name:district,parent_id:target?.id??null,parent:parent};});
    const missingParents=districts.filter(d=>!d.parent_id).map(d=>d.name);
    out.push({id:m.id,country:m.country,bbox:m.bbox,area_labels:AREA_LABELS[m.id],districts:districts.filter(d=>d.parent_id),places});
    report[m.id]={places:places.length,places_whose_main_name_is_ambiguous:places.filter(p=>p.ambiguous_names.includes(p.name)).map(p=>p.name),districts_without_parent:missingParents};
  }
  // Check the earlier proposed place list (docs/engineering/TEST_SCOPE_METROS_2026-10-22.json) against GeoNames.
  const spec=JSON.parse(readFileSync(resolve("../docs/engineering/TEST_SCOPE_METROS_2026-10-22.json"),"utf8"));
  for(const sm of spec.metros){
    const metro=out.find(x=>x.id===sm.id),known=new Set([...metro.places.flatMap((p:any)=>[...p.names,...p.ambiguous_names].map(fold)),...metro.districts.map((d:any)=>fold(d.name)),...metro.area_labels.map(fold)]);
    const listed:string[]=Object.values(sm.places).flat() as string[];
    report[sm.id].spec_places_not_in_geonames=listed.filter(x=>!known.has(fold(x.replace(/\s*\(.*\)$/,""))));
  }
  const data={version:"metro-places-v1",generated_at:new Date().toISOString(),source:{name:"GeoNames cities1000",url:"https://download.geonames.org/export/dump/cities1000.zip",licence:"CC BY 4.0",attribution:"Place names and coordinates © GeoNames (geonames.org), CC BY 4.0",zip_sha256:zipSha??null},rules:"Feature class P inside each metro basemap bbox. A name is ambiguous when another same-named place elsewhere in the same country has at least 1/5 of the population; ambiguous names need a listed region qualifier. Districts absent from cities1000 fold into their containing town (DISTRICT_PARENT).",metros:out};
  writeFileSync("src/data/metro-places-v1.json",JSON.stringify(data)+"\n");
  console.log(JSON.stringify(report,null,1));
}
if(process.argv[1]&&/build-metro-places/.test(process.argv[1]))main();
