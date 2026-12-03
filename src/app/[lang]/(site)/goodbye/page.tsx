import type { Metadata } from "next";
import { headers } from "next/headers";

import { parseInstallId } from "@/lib/growth/install-id";
import { storeRule } from "@/lib/growth/store";
import { addressOf } from "@/lib/security/address";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { GoodbyeForm } from "@/site/growth/goodbye-form";
import { getMessages } from "@/site/i18n/server";
import { UNDER_NAV } from "@/site/nav/nav-space";
import { Container } from "@/site/ui/container";
import { DarkPage } from "@/site/ui/page-theme";
import { Underlined } from "@/site/ui/underlined";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { goodbye } = await getMessages();
  return { title: goodbye.metaTitle, description: goodbye.metaDescription, robots: { index: false, follow: false } };
}

/** Marks the install removed. Idempotent, so a reload changes nothing. Never throws. */
async function recordRemoval(installId: string): Promise<void> {
  if (!supabaseConfigured()) return;
  if (!(await hitLimit("goodbye.ip", ipSubject(addressOf(await headers())))).allowed) return;
  try {
    const { error } = await supabase().rpc("growth_install_uninstalled", { p_install: installId });
    if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("growth_install_uninstalled failed", error.code);
  } catch {
    console.error("growth_install_uninstalled failed");
  }
}

/**
 * The page Chrome opens when Coere is removed (docs/accounts.md 17):
 * /goodbye?i=<install id>. It marks that install removed, thanks the
 * person, and asks why, if they want to say. The form shows only with a
 * well formed id. The extension always opens the English address; the
 * other languages are there for the language menu.
 */
export default async function GoodbyePage({ searchParams }: PageProps<"/[lang]/goodbye">) {
  const query = await searchParams;
  const install = parseInstallId(typeof query.i === "string" ? query.i : null);
  if (install) await recordRemoval(install.id);
  const { goodbye: t } = await getMessages();
  const store = storeRule();

  return (
    <DarkPage>
      <section className={`pt-[152px] pb-28 md:pt-[184px] md:pb-40 ${UNDER_NAV}`}>
        <Container>
          <div className="mx-auto max-w-[680px]">
            <h1 className="text-[2.25rem] leading-[1.08] font-medium tracking-[-0.04em] text-white text-balance md:text-[3rem]">{t.heading}</h1>
            <p className="mt-5 text-[18px] leading-relaxed text-white/70 text-pretty">{t.lede}</p>
            {install ? (
              <GoodbyeForm
                installId={install.id}
                words={{ question: t.question, reasons: t.reasons, noteLabel: t.noteLabel, noteHint: t.noteHint, send: t.send, sending: t.sending, pickOne: t.pickOne, thanks: t.thanks }}
              />
            ) : null}
            <p className="mt-14 text-[15px] text-white/60">
              {t.again}{" "}
              <a href={store} className="group font-medium text-white">
                <Underlined>{t.againLink}</Underlined>
              </a>
            </p>
          </div>
        </Container>
      </section>
    </DarkPage>
  );
}
