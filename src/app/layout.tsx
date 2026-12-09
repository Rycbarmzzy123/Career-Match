import type { Metadata } from "next";
import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace-shell";
import "./globals.css";
import {headers} from "next/headers";
import {requestHtmlLanguage} from "@/lib/page-metadata";
import {DocumentFrame} from "@/components/document-frame";

export const metadata: Metadata = { title: "CareerMatch", description: process.env.NEXT_PUBLIC_CAREERMATCH_PUBLIC_BETA==='1'?"CareerMatch beta · Local CV comparison and sourced jobs":"CareerMatch private preview",robots:{index:false,follow:false}, icons: { icon: [
  { url: "/brand/icon.svg", type: "image/svg+xml", sizes: "any" },
  { url: "/brand/icon-dark.svg", type: "image/svg+xml", sizes: "any", media: "(prefers-color-scheme: dark)" },
] } };

// A single root survives locale navigation. Candidate data stays only in React memory.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang=requestHtmlLanguage(await headers());
  return <DocumentFrame lang={lang}><WorkspaceShell>{children}</WorkspaceShell></DocumentFrame>;
}
