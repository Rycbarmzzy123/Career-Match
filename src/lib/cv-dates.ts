/** Literal date extraction shared by education and the experience parser. */
// Only real month names (English and German) may precede a year: "Management 2019" is not a date.
const MONTHS="(?:Jan(?:uary|uar)?|J[äa]n(?:ner)?|Feb(?:ruary|ruar)?|M[äa]r(?:ch|z)?|Maerz|Apr(?:il)?|Ma[iy]|June?|Juni|July?|Juli|Aug(?:ust)?|Sep(?:t(?:ember)?)?|O[ck]t(?:ober)?|Nov(?:ember)?|De[cz](?:ember)?)";
export const CV_DATE_TOKEN=`(?:(?<![A-Za-zÄÖÜäöüß])${MONTHS}\\.?\\s+\\d{4}(?!\\d)|(?<!\\d)\\d{1,2}[/\\.]\\d{4}(?!\\d)|(?<!\\d)\\d{4}[-/]\\d{1,2}(?!\\d)|\\d{4}年(?:\\d{1,2}月)?|(?<![\\d.,/])\\d{4}(?![\\d.,/]?\\d))`;
const expectedWords="(?:Expected(?:\\s+graduation)?|voraussichtlicher\\s+Abschluss|voraussichtlich|erwarteter\\s+Abschluss|预计毕业|預計畢業|预计|預計)";
const ongoingWords="(?:Present|Current|Ongoing|Now|today|heute|jetzt|laufend|至今|现在|現在)";
const range=new RegExp(`(${CV_DATE_TOKEN})\\s*(?:-|–|—|to|bis|until|至)\\s*(?:(${expectedWords}\\s*:?\\s*)?(${CV_DATE_TOKEN})|(${ongoingWords}))`,"i");
const expected=new RegExp(`${expectedWords}\\s*[:：]?\\s*(${CV_DATE_TOKEN})`,"i");
// "since 2024" / "seit 10/2023" is an open-ended range.
const since=new RegExp(`(?<![A-Za-zÄÖÜäöüß])(?:since|seit)\\s+(${CV_DATE_TOKEN})`,"i");
export function readCVTiming(line:string) {
  const match=line.match(range),expectedDate=(match?.[2]?match[3]:"")||line.match(expected)?.[1]||"";
  const open=!match?line.match(since):null;
  const ongoing=!!(match?.[4]||open||expectedDate||/\b(?:degree in progress|currently enrolled|still studying|in progress|laufend|derzeit immatrikuliert)\b|在读|在讀/i.test(line));
  return{start:match?.[1]??open?.[1]??"",end:ongoing?"":match?.[3]??"",ongoing,expected_graduation:expectedDate};
}
export function withoutCVTiming(line:string) {
  return line.replace(range," ").replace(expected," ").replace(since," ").replace(new RegExp(`(?<![A-Za-z0-9])${CV_DATE_TOKEN}(?![A-Za-z0-9])`,"gi")," ");
}
