/** Reviewed exact postal/city witnesses, not a general 68xxx rule or a street-level audit. */
export const MANNHEIM_POSTAL_EVIDENCE='https://www.mannheim.de/sites/default/files/2025-11/01_Deutsch_FlyerGrundschule_2026_v2_web.pdf';
export const MANNHEIM_VERIFIED_POSTCODES=['68159','68163','68167','68169','68199','68259','68305','68307','68309'] as const;
export function aldiLocationEvidence(location:string):{raw_admin1?:string;postal_code?:string;admin1_conflict?:boolean;city_evidence_url?:string}{
 const match=/^Mannheim,\s*(BW|RP),\s*DE,\s*(\d{5})$/.exec(location);
 if(!match)return{};
 const raw_admin1=match[1],postal_code=match[2];
 return{raw_admin1,postal_code,admin1_conflict:raw_admin1==='RP',...(MANNHEIM_VERIFIED_POSTCODES.includes(postal_code as typeof MANNHEIM_VERIFIED_POSTCODES[number])?{city_evidence_url:MANNHEIM_POSTAL_EVIDENCE}:{})};
}
