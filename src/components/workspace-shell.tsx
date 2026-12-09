"use client";

import { useEffect, type ReactNode } from "react";
import {translator,htmlLang} from "@/lib/translate";
import { usePathname } from "next/navigation";
import { getDictionary, isLocale, isSection, type Locale, type Section } from "@/lib/i18n";
import { Navigation } from "./navigation";
import { CandidateSession, CandidateUpload, CandidateMatches, CandidateHeatmap, PrivacyPanel, SourcesPanel, SiteFooter } from "./candidate-session";
import {PreviewInformation} from "./preview-information";
import { ApplicationsTracker } from "./applications-tracker";
import {CompanyDirectory} from "./company-directory";

export function WorkspaceContent({ locale, section, children }: { locale: Locale; section: Section; children: ReactNode }) {
  // No locale key: upload/parser/editor/map state must not remount on language changes.
  if (section === "upload") return <CandidateUpload locale={locale}/>;
  if (section === "matches") return <CandidateMatches locale={locale}/>;
  if (section === "heatmap") return <CandidateHeatmap/>;
  if (section === "companies") return <CompanyDirectory locale={locale}/>;
  if (section === "privacy") return <PrivacyPanel/>;
  if (section === "applications") return <ApplicationsTracker locale={locale}/>;
  if (section === "methodology" || section === "preview") return <div className="page-stack"><PreviewInformation locale={locale} methodology/><SourcesPanel/></div>;
  return children;
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname(), [, language, requestedSection = "upload"] = pathname.split("/");
  const locale = isLocale(language) ? language : "en";
  useEffect(() => { document.documentElement.lang = htmlLang(locale); }, [locale]);
  if (!isLocale(language) || !isSection(requestedSection)) return children;
  return <>
    <a className="skip-link" href="#main-content">{translator(locale)("Skip to content", "跳到主要内容")}</a>
    <Navigation locale={locale} dictionary={getDictionary(locale)}/>
    <main id="main-content" tabIndex={-1} className="workspace">
      <CandidateSession locale={locale}><WorkspaceContent locale={locale} section={requestedSection}>{children}</WorkspaceContent><SiteFooter/></CandidateSession>
    </main>
  </>;
}
