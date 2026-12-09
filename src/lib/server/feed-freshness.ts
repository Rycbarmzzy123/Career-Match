/** Internal aging basis may be coarser/older than the project's metadata validation time. */
export function feedRowTime(row:{validated_at:string;freshness_basis_at?:string}){return Math.min(Date.parse(row.validated_at),Date.parse(row.freshness_basis_at??row.validated_at));}
