/** Retry-After may be delta seconds or an HTTP date. Never shorten the normal cooldown. */
export function retryAfterAt(value:string|null,now:number,minimumSeconds:number){
 const text=value?.trim()??'',parsed=/^\d+$/.test(text)?now+Number(text)*1000:/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),/i.test(text)?Date.parse(text):NaN;
 return new Date(Math.min(8640000000000000,Math.max(now+minimumSeconds*1000,Number.isNaN(parsed)?0:parsed))).toISOString();
}
