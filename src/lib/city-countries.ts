/**
 * City -> country fallback for location text that names a city but no country
 * (e.g. "London", "Berlin", "Munich Hybrid"). Used only when no country name/code
 * was found. Keys are matched without diacritics and case-insensitively.
 */
const MARKET: Record<string, string[]> = {
  GB: ["london","manchester","edinburgh","glasgow","leeds","liverpool","bristol","sheffield","nottingham","leicester","coventry","belfast","cardiff","swansea","newcastle upon tyne","sunderland","southampton","portsmouth","brighton","oxford","milton keynes","aberdeen","dundee","inverness","york","bath","exeter","norwich","derby","stoke-on-trent","wolverhampton","bournemouth","guildford","slough","basingstoke","cheltenham","chester","watford","stevenage","crawley","harlow","luton","northampton","peterborough","ipswich","colchester","chelmsford","maidstone","canterbury","bradford","huddersfield","wakefield","middlesbrough","hull","kingston upon hull","preston","blackpool","bolton","stockport","salford","warrington","wigan","solihull","stirling","livingston","farnborough","bracknell","woking","staines","uxbridge","croydon","hammersmith","canary wharf","shoreditch","farringdon","greater london","city of london","england","scotland","wales"],
  IE: ["dublin","cork","galway","limerick","waterford","athlone","kilkenny","sligo","drogheda","dundalk","shannon","letterkenny","wexford","carlow","tralee","navan"],
  DE: ["berlin","munich","muenchen","munchen","hamburg","frankfurt","frankfurt am main","cologne","koln","koeln","dusseldorf","duesseldorf","stuttgart","leipzig","dresden","hannover","nuremberg","nurnberg","nuernberg","bremen","essen","dortmund","bonn","mannheim","karlsruhe","heidelberg","augsburg","wiesbaden","mainz","munster","muenster","aachen","bielefeld","bochum","wuppertal","freiburg","freiburg im breisgau","kiel","lubeck","luebeck","rostock","magdeburg","erfurt","jena","potsdam","braunschweig","kassel","osnabruck","osnabrueck","oldenburg","regensburg","ingolstadt","wurzburg","wuerzburg","ulm","darmstadt","heilbronn","pforzheim","gottingen","goettingen","saarbrucken","saarbruecken","paderborn","chemnitz","halle","halle (saale)","erlangen","furth","fuerth","konstanz","tubingen","tuebingen","walldorf","eschborn","garching","unterschleissheim","ismaning","herzogenaurach","wolfsburg","gutersloh","guetersloh","duisburg","gelsenkirchen","krefeld","monchengladbach","moenchengladbach","neuss","leverkusen","oberhausen","hagen","hamm","siegen","trier","koblenz","ludwigshafen","offenbach","bad homburg","sindelfingen","boblingen","boeblingen","esslingen","reutlingen","lingen","emden","flensburg","schwerin","cottbus","gera","zwickau","bamberg","bayreuth","passau","landshut","rosenheim","kempten","friedrichshafen","ravensburg"],
  FR: ["paris","lyon","marseille","toulouse","nice","nantes","strasbourg","montpellier","bordeaux","lille","rennes","reims","grenoble","dijon","angers","nimes","clermont-ferrand","le mans","aix-en-provence","brest","tours","amiens","limoges","annecy","perpignan","metz","besancon","orleans","rouen","mulhouse","caen","nancy","avignon","poitiers","la rochelle","pau","bayonne","biarritz","cannes","antibes","sophia antipolis","valbonne","la defense","boulogne-billancourt","neuilly-sur-seine","issy-les-moulineaux","levallois-perret","saint-denis","courbevoie","puteaux","nanterre","versailles","massy","saclay","niort","chambery","valence","lorient","vannes","quimper","saint-nazaire","le havre","calais","dunkerque","troyes","colmar","ile-de-france"],
  ES: ["madrid","barcelona","seville","sevilla","zaragoza","malaga","murcia","palma","palma de mallorca","las palmas","bilbao","alicante","valladolid","vigo","gijon","a coruna","la coruna","vitoria","vitoria-gasteiz","elche","oviedo","santander","pamplona","san sebastian","donostia","almeria","burgos","castellon","tarragona","girona","lleida","logrono","badajoz","caceres","huelva","cadiz","jerez","marbella","tenerife","santa cruz de tenerife","sant cugat del valles","alcobendas","getafe","leganes","pozuelo de alarcon","las rozas","tres cantos","catalonia","catalunya","andalusia"],
  PT: ["lisbon","lisboa","porto","oporto","braga","coimbra","aveiro","faro","funchal","setubal","leiria","viseu","guimaraes","evora","matosinhos","oeiras","cascais","sintra","amadora"],
  IT: ["rome","roma","milan","milano","turin","torino","bologna","genoa","genova","palermo","bari","catania","verona","padua","padova","trieste","brescia","bergamo","modena","parma","reggio emilia","perugia","pisa","cagliari","ancona","trento","bolzano","udine","vicenza","treviso","monza","como","pavia","lecce","salerno","messina","pescara","rimini","ferrara","siena","lucca","livorno","novara","alessandria","cuneo","ivrea"],
  NL: ["amsterdam","rotterdam","the hague","den haag","'s-gravenhage","utrecht","eindhoven","groningen","tilburg","almere","breda","nijmegen","arnhem","haarlem","enschede","apeldoorn","amersfoort","zaandam","zwolle","leiden","maastricht","dordrecht","delft","hilversum","amstelveen","hoofddorp","schiphol","diemen","leeuwarden","den bosch","'s-hertogenbosch","ede","wageningen","deventer","venlo","alkmaar","helmond","veldhoven","capelle aan den ijssel","rijswijk","zoetermeer","nieuwegein","houten","schiedam","naarden","bussum","heerlen","sittard"],
  BE: ["brussels","bruxelles","brussel","antwerp","antwerpen","anvers","ghent","gent","gand","bruges","brugge","liege","luik","leuven","louvain","louvain-la-neuve","namur","mechelen","hasselt","kortrijk","charleroi","mons","aalst","ostend","oostende","wavre","zaventem","diegem","machelen","genk"],
  LU: ["luxembourg city","ville de luxembourg","esch-sur-alzette","differdange","kirchberg","leudelange","strassen","bertrange","munsbach","capellen","betzdorf"],
  AT: ["vienna","wien","graz","linz","salzburg","innsbruck","klagenfurt","villach","wels","st. polten","st polten","sankt polten","dornbirn","bregenz","leoben","krems","eisenstadt","steyr","hagenberg"],
  DK: ["copenhagen","kobenhavn","aarhus","arhus","odense","aalborg","esbjerg","kolding","vejle","horsens","randers","roskilde","herning","lyngby","kongens lyngby","ballerup","hellerup","glostrup","billund","sonderborg","bagsvaerd","soborg"],
  SE: ["stockholm","gothenburg","goteborg","malmo","uppsala","linkoping","vasteras","orebro","norrkoping","helsingborg","jonkoping","umea","lund","boras","sundsvall","gavle","karlstad","vaxjo","lulea","halmstad","kista","solna","sundbyberg","sodertalje","nacka","skelleftea","ostersund","kalmar","karlskrona","trollhattan"],
  FI: ["helsinki","espoo","tampere","vantaa","oulu","turku","jyvaskyla","lahti","kuopio","pori","joensuu","lappeenranta","hameenlinna","vaasa","seinajoki","rovaniemi","kotka","salo","porvoo","kajaani"],
  PL: ["warsaw","warszawa","krakow","cracow","lodz","wroclaw","poznan","gdansk","szczecin","bydgoszcz","lublin","bialystok","katowice","gdynia","czestochowa","radom","torun","sosnowiec","rzeszow","kielce","gliwice","olsztyn","opole","zielona gora","sopot","bielsko-biala","tychy","plock","elblag","tarnow","legnica"],
  CZ: ["prague","praha","brno","ostrava","plzen","pilsen","liberec","olomouc","ceske budejovice","hradec kralove","pardubice","zlin","usti nad labem","jihlava","karlovy vary"],
  SK: ["bratislava","kosice","presov","zilina","banska bystrica","nitra","trnava","trencin","martin","poprad"],
  HU: ["budapest","debrecen","szeged","miskolc","pecs","gyor","nyiregyhaza","kecskemet","szekesfehervar","szombathely","veszprem"],
  SI: ["ljubljana","maribor","celje","kranj","koper","novo mesto"],
  HR: ["zagreb","split","rijeka","osijek","zadar","pula","dubrovnik","varazdin","slavonski brod","sibenik"],
  RO: ["bucharest","bucuresti","cluj-napoca","cluj","timisoara","iasi","constanta","craiova","brasov","galati","ploiesti","oradea","sibiu","arad","pitesti","bacau","targu mures","suceava"],
  BG: ["sofia","plovdiv","varna","burgas","ruse","stara zagora","pleven","veliko tarnovo","blagoevgrad"],
  GR: ["athens","athina","thessaloniki","patras","heraklion","larissa","volos","ioannina","chania","kalamata","piraeus","marousi","maroussi","kifisia","chalandri","glyfada"],
  CY: ["nicosia","lefkosia","limassol","lemesos","larnaca","paphos","famagusta"],
  MT: ["valletta","sliema","st julian's","st julians","saint julian's","birkirkara","msida","gzira","san gwann","mosta","qormi","ta' xbiex","ta xbiex","swieqi","pieta","mriehel","naxxar","gozo"],
  EE: ["tallinn","tartu","narva","parnu"],
  LV: ["riga","daugavpils","liepaja","jelgava","jurmala","ventspils"],
  LT: ["vilnius","kaunas","klaipeda","siauliai","panevezys"],
};

/** Cities outside GB+EU27 that commonly appear without a country. */
const OUTSIDE = ["zurich","zuerich","geneva","geneve","genf","basel","bern","lausanne","lugano","zug","winterthur","st. gallen","oslo","bergen","trondheim","stavanger","tromso","reykjavik","vaduz","monaco","istanbul","ankara","izmir","kyiv","kiev","lviv","kharkiv","odesa","odessa","minsk","moscow","saint petersburg","st. petersburg","belgrade","novi sad","sarajevo","skopje","tirana","podgorica","chisinau","tbilisi","yerevan","baku","tel aviv","tel aviv-yafo","ramat gan","herzliya","haifa","jerusalem","petah tikva","dubai","abu dhabi","doha","riyadh","jeddah","cairo","casablanca","rabat","tunis","lagos","nairobi","cape town","johannesburg","bengaluru","bangalore","mumbai","pune","hyderabad","chennai","gurgaon","gurugram","noida","new delhi","delhi","kolkata","ahmedabad","singapore","hong kong","shanghai","beijing","shenzhen","guangzhou","taipei","seoul","tokyo","osaka","sydney","melbourne","brisbane","auckland","wellington","manila","jakarta","kuala lumpur","bangkok","ho chi minh city","hanoi","sao paulo","rio de janeiro","buenos aires","mexico city","bogota","lima","santiago de chile","montevideo","toronto","montreal","vancouver","ottawa","calgary","waterloo, on","new york","new york city","nyc","san francisco","sf bay area","bay area","los angeles","seattle","chicago","austin","boston","denver","atlanta","miami","dallas","houston","menlo park","palo alto","mountain view","sunnyvale","san jose","san mateo","redwood city","south san francisco","oakland","san diego","washington, d.c.","washington dc","phoenix","philadelphia","pittsburgh","salt lake city","raleigh","nashville","detroit","minneapolis","portland, or","las vegas","charlotte","columbus","indianapolis","kansas city","st. louis","new jersey","silicon valley","new england","new south wales","nova scotia","new york state","sf","chi","atl","cdmx","baltimore","emeryville","bellevue","reston","addison","westlake","irvine","santa monica","boulder","cupertino","burlington, ma"];

/** Names shared with well-known places elsewhere: never resolved without a country. */
const AMBIGUOUS = new Set(["cambridge","birmingham","valencia","cordoba","merida","santiago","leon","hamilton","victoria","richmond","kingston","portland","perth","newcastle","naples","venice","florence","alexandria","hanover","toledo","granada","salamanca","lancaster","worcester","plymouth","reading","durham","gloucester","london, on","waterloo","sparta","odense, tx","lima","nantes, tx","georgetown","dover","windsor","middletown","manchester, nh","paris, tx","berlin, nh","dublin, oh","dublin, ca"]);

/** Region tokens that put a city clause outside the market (US states, CA provinces, AU states). */
// DE (Delaware), MT (Montana) and SK (Saskatchewan) are omitted: they collide with market country codes.
const CONFLICT_TOKENS = new Set(["AL","AK","AZ","AR","CO","CT","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC","CA","US","USA","ON","QC","BC","AB","MB","NS","NB","NSW","VIC","QLD"]);
const CONFLICT_NAMES = ["alabama","alaska","arizona","arkansas","california","colorado","connecticut","delaware","florida","hawaii","idaho","illinois","indiana","iowa","kansas","kentucky","louisiana","maine","maryland","massachusetts","michigan","minnesota","mississippi","missouri","montana","nebraska","nevada","new hampshire","new mexico","north carolina","north dakota","ohio","oklahoma","oregon","pennsylvania","rhode island","south carolina","south dakota","tennessee","texas","utah","vermont","virginia","west virginia","wisconsin","wyoming","ontario","quebec","british columbia","alberta","manitoba","nova scotia","new south wales","queensland"];

export const fold = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/g, " ").trim();
const cityToCountry = new Map<string, string>();
for (const [code, cities] of Object.entries(MARKET)) for (const city of cities) cityToCountry.set(fold(city), code);
const outsideCities = new Set(OUTSIDE.map(fold));
const conflictNames = new Set(CONFLICT_NAMES);

/** Remove work-mode and office decorations around a city field. */
function cleanField(field: string) {
  return fold(field)
    .replace(/^(?:office|home|remote|hybrid|on-?site)\s*(?:based)?\s*[-–—:]?\s*/i, "")
    .replace(/\s*(?:\b(?:hybrid|remote|office|on-?site|hq|headquarters|area|metropolitan area|metro area|region)\b)+$/i, "")
    .replace(/^greater\s+(?!london)/, "")
    .replace(/^\d[\d\s-]{2,8}\s+/, "") // leading postcode: "3511 ED Utrecht" handled below
    .trim();
}

export type CityCountryResult = { countries: string[]; outside: boolean };

/**
 * Resolve one location clause (already split from multi-location text) by its fields.
 * Returns market countries for known cities, or outside=true for known outside cities or
 * US/CA/AU region tokens. Ambiguous names resolve to nothing.
 */
export function cityCountries(clause: string): CityCountryResult {
  const rawFields = clause.split(/[,()\[\]]|\s[-–—|]\s/).map(f => f.trim()).filter(Boolean);
  if (rawFields.some(f => CONFLICT_TOKENS.has(f.replace(/\./g, "").toUpperCase()) || conflictNames.has(fold(f)))) return { countries: [], outside: true };
  const whole = fold(clause);
  if (AMBIGUOUS.has(whole)) return { countries: [], outside: false };
  const found = new Set<string>();
  let outside = false;
  for (const raw of rawFields) {
    // Longest candidate first, so "New York" never falls through to "York".
    // Word windows cover "Stationsplein 32, 3511 ED Utrecht" and "London EC2V 7HR".
    const cleaned = cleanField(raw), words = cleaned.split(" ");
    const candidates = [fold(raw), cleaned];
    for (let n = Math.min(3, words.length - 1); n >= 1; n--) candidates.push(words.slice(-n).join(" "), words.slice(0, n).join(" "));
    for (const candidate of candidates) {
      if (!candidate) continue;
      if (AMBIGUOUS.has(candidate)) break;
      const code = cityToCountry.get(candidate);
      if (code) { found.add(code); break; }
      if (outsideCities.has(candidate)) { outside = true; break; }
    }
  }
  // Contradictory clause (a market city plus an outside city in one undivided clause): no guess.
  if (found.size && outside) return { countries: [], outside: false };
  // "Dublin, London": every resolved field is a market city, so all of them are listed.
  return { countries: [...found].sort(), outside };
}
