"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isSection, navigationSections, type Dictionary, type Locale, type Section } from "@/lib/i18n";
import { useApplications } from "@/lib/applications";

/** Translucent top bar: brand, five primary sections, language switch. */
export function Navigation({ locale, dictionary }: { locale: Locale; dictionary: Dictionary }) {
  const pathname = usePathname(), app = useApplications();
  const segment = pathname.split("/")[2] ?? "upload";
  const activeSection: Section = isSection(segment) ? segment : "upload";
  const open = app.records.filter(r => !["rejected", "withdrawn"].includes(r.status)).length;
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href={`/${locale}/upload`} className="brand" aria-label="CareerMatch">
          <img className="brand-lockup" src="/brand/lockup.svg" width={359} height={82} alt="" aria-hidden="true" />
          <img className="brand-icon" src="/brand/icon.svg" width={100} height={100} alt="" aria-hidden="true" />
        </Link>
        <nav aria-label={dictionary.navigation} className="top-nav">
          {navigationSections.map(section => (
            <Link key={section} href={`/${locale}/${section}`} aria-current={activeSection === section ? "page" : undefined} className={`nav-link ${activeSection === section ? "active" : ""}`}>
              {dictionary[section]}{section === "applications" && open > 0 && <span className="nav-count">{open}</span>}
            </Link>
          ))}
        </nav>
        <div className="lang-switch" role="group" aria-label={dictionary.language}>
          <Link href={`/en/${activeSection}`} aria-current={locale === "en" ? "page" : undefined} hrefLang="en" lang="en" className={locale === "en" ? "selected" : ""}>EN</Link>
          <Link href={`/de/${activeSection}`} aria-current={locale === "de" ? "page" : undefined} hrefLang="de" lang="de" className={locale === "de" ? "selected" : ""}>DE</Link>
          <Link href={`/zh/${activeSection}`} aria-current={locale === "zh" ? "page" : undefined} hrefLang="zh-Hans" lang="zh-Hans" className={locale === "zh" ? "selected" : ""}>中文</Link>
        </div>
      </div>
    </header>
  );
}
