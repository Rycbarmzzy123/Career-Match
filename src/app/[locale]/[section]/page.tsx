import { notFound } from "next/navigation";
import Link from "next/link";
import { getDictionary, isLocale, isSection } from "@/lib/i18n";
import {metadataFor} from "@/lib/page-metadata";
import {translator} from "@/lib/translate";
export async function generateMetadata({params}:{params:Promise<{locale:string;section:string}>}){const {locale,section}=await params;return metadataFor(locale,section);}

export default async function SectionPage({
  params,
}: {
  params: Promise<{ locale: string; section: string }>;
}) {
  const { locale, section } = await params;
  if (!isLocale(locale) || !isSection(section)) notFound();
  // Stateful views live in the shared root, above the changing locale segment.
  if (["upload", "matches", "applications", "privacy", "heatmap", "companies", "preview", "methodology"].includes(section)) return null;

  return (
    <section className="panel empty-state"><h1>
      {getDictionary(locale)[section]}
    </h1><p>{translator(locale)("Coming later. Review your CV and profile, then compare jobs from connected sources. Apply directly on the official job page.", "此功能尚未开放。你可以先核对简历资料，再比较已接入来源的职位。申请请在官方职位页自行完成。")}</p><Link className="primary" href={`/${locale}/upload`}>{translator(locale)("Go to CV & profile", "前往简历与资料")} →</Link></section>
  );
}
