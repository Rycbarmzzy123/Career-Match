import type {MetadataRoute} from "next";
/** Crawler exclusion only, never privacy/access control. Public release is not authorised. */
export default function robots():MetadataRoute.Robots{return{rules:{userAgent:"*",disallow:"/"}};}
