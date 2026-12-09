import {NextResponse,type NextRequest} from "next/server";
import {REQUEST_LOCALE_HEADER,routeLocale} from "./lib/page-metadata";
import {INVITE_REALM,inviteAllowed,inviteConfigured,inviteMode} from "./lib/invite-access";

/** Invite-only gate for the hosted user test, then path-derived SSR language (never an access credential). */
export function proxy(request:NextRequest){
  const noindex={"X-Robots-Tag":"noindex, nofollow","Cache-Control":"no-store"};
  if(inviteMode()){
    if(!inviteConfigured())return new NextResponse("This test site is not configured yet.",{status:503,headers:noindex});
    if(!inviteAllowed(request.headers.get("authorization")))return new NextResponse("CareerMatch user test: please sign in with the password from your invitation.",{status:401,headers:{...noindex,"WWW-Authenticate":`Basic realm="${INVITE_REALM}", charset="UTF-8"`}});
  }
  const path=request.nextUrl.pathname;
  if(!/^\/(en|zh|de)(\/|$)/.test(path)){const r=NextResponse.next();r.headers.set("X-Robots-Tag","noindex, nofollow");return r;}
  const values=new Headers(request.headers);values.set(REQUEST_LOCALE_HEADER,routeLocale(path));
  const response=NextResponse.next({request:{headers:values}});response.headers.set("X-Robots-Tag","noindex, nofollow");return response;
}
// Everything except Next's hashed build assets (they hold no job or user data).
export const config={matcher:["/((?!_next/static|_next/image).*)"]};
