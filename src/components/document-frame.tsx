import type {ReactNode} from "react";
export function DocumentFrame({lang,children}:{lang:"en"|"zh-Hans"|"de";children:ReactNode}){return <html lang={lang} suppressHydrationWarning><body>{children}</body></html>;}
