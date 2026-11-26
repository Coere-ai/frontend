"use client";

import { usePathname } from "next/navigation";
import Link from "@/site/i18n/link";
import { useEffect, useRef, useState, type FocusEvent } from "react";
import GlassSurface from "@/site/bits/GlassSurface";
import { navTabs, startHref, type NavTabId } from "@/site/content/navigation";
import { useMessages } from "@/site/i18n/client";
import { CloseIcon, MenuIcon } from "@/site/ui/icons/interface-icons";
import { SoftLink } from "@/site/ui/soft-button";
import { AccountLink } from "./account-link";
import { BrandLockup } from "./brand-lockup";
import { LanguageMenu } from "./language-menu";
import { MegaPanel, MenuBackdrop } from "./mega-panel";
import { MobileMenu } from "./mobile-menu";
import { NavPostsProvider, type NavPost } from "./nav-posts";
import { NavTab } from "./nav-tab";
import { NAV_BAR_HEIGHT } from "./nav-space";
import { closeWhenWide, FOCUSABLE, useMenu, WIDE_LAYOUT } from "./use-menu";
import { useNavTone } from "./use-nav-tone";

/**
 * The navbar: a floating bar of glass with soft square corners, inset from
 * the page edges and stuck to the top, so what scrolls under it bends at
 * its rim. The brand and the tabs sit on the left; the language, Log in and
 * Start for free on the right. A light white tint inside the glass keeps
 * the words readable over white pages and over the hero's animation. On a
 * dark page, which every page of the site now is, the glass turns dark and
 * the words white (see use-nav-tone). The blog menus show `posts`, the
 * newest posts' slug, title and cover from the site layout, so the post
 * list itself stays on the server. Each tab's menu opens on hover or from
 * the tab's menu button (nav-tab.tsx). Below lg the menu button opens the
 * phone menu, which takes focus, closes on Escape and leaves the page
 * behind it inert while open. It also closes when the window widens to lg,
 * where it and its button are hidden, and on a move to another page.
 */
export function Navbar({ posts }: { posts: readonly NavPost[] }) {
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const buttons = useRef<Partial<Record<NavTabId, HTMLButtonElement | null>>>({});
  // Escape from inside a menu goes back to its tab's button; from a hover, focus stays where it was.
  const menu = useMenu({
    onEscape: (id) => {
      if (header.current?.contains(document.activeElement)) buttons.current[id]?.focus();
    },
  });
  const tone = useNavTone();
  const pathname = usePathname();
  // The page the phone menu was opened on, so a move to another page closes it.
  const [mobileOpenOn, setMobileOpenOn] = useState<string | null>(null);
  const mobileOpen = mobileOpenOn !== null && mobileOpenOn === pathname;
  // Forget it, so coming back to that page (Back, then Forward) does not open it again.
  if (mobileOpenOn !== null && !mobileOpen) setMobileOpenOn(null);
  const setMobileOpen = (open: boolean) => setMobileOpenOn(open ? pathname : null);
  const t = useMessages("chrome").nav;

  /** Tab out of the open panel: back to its tab's button, or on to what follows that button in the bar. */
  function tabOut(to: "after" | "opener") {
    const opener = menu.open ? buttons.current[menu.open] : null;
    if (!opener) return;
    if (to === "opener") return opener.focus();
    const stops = [...(header.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((node) => !node.closest("#site-menu, #mobile-menu") && node.offsetParent !== null);
    menu.close();
    stops[stops.indexOf(opener) + 1]?.focus();
  }

  // The phone menu: Escape closes it and gives focus back to its button, and the page behind it is inert.
  // The wide layout hides the menu and its button, so widening to it closes the menu too.
  useEffect(() => {
    if (!mobileOpen || !header.current) return;
    const unwatch = closeWhenWide(window.matchMedia(WIDE_LAYOUT), () => setMobileOpenOn(null));
    const behind = [...(header.current.parentElement?.children ?? [])].filter((node): node is HTMLElement => node !== header.current && node instanceof HTMLElement && !node.inert);
    for (const node of behind) node.inert = true;
    const onKey = (event: KeyboardEvent) => {
      // The language menu inside closes itself first.
      if (event.key !== "Escape" || (event.target as Element | null)?.closest?.("[role='menu']")) return;
      setMobileOpenOn(null);
      toggle.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unwatch();
      for (const node of behind) node.inert = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  // Focus leaving the whole header closes the menu, for keyboard users.
  function onBlur(event: FocusEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) menu.close();
  }

  return (
    <NavPostsProvider posts={posts}>
      <header ref={header} data-tone={tone} className="group/nav sticky top-0 z-50 px-3 pt-3 sm:px-4 md:px-6" onMouseLeave={() => menu.hide()} onBlur={onBlur}>
        <div className="relative mx-auto max-w-[1392px]">
          <GlassSurface
            width="100%"
            height={NAV_BAR_HEIGHT}
            borderRadius={18}
            backgroundOpacity={0.62}
            saturation={1.5}
            brightness={52}
            opacity={0.9}
            blur={10}
            displace={0.5}
            distortionScale={-80}
            redOffset={0}
            greenOffset={2}
            blueOffset={4}
            // A fine light edge and a soft drop shadow in place of the glass's own grey inner rim.
            className={
              tone === "dark"
                ? "bg-[rgba(14,14,28,0.5)]! shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14),inset_0_1px_0_rgba(255,255,255,0.18),0_12px_32px_-14px_rgba(0,0,0,0.6)]! transition-[background-color,box-shadow] duration-300"
                : "shadow-[inset_0_0_0_1px_rgba(255,255,255,0.75),inset_0_1px_0_rgba(255,255,255,0.9),0_0_0_1px_rgba(20,17,15,0.06),0_12px_32px_-14px_rgba(20,17,15,0.2)]! transition-[background-color,box-shadow] duration-300"
            }
          >
            <div className="flex w-full items-center justify-between gap-4 pr-1 pl-3">
              <div className="flex items-center gap-6 xl:gap-8">
                <Link href="/" aria-label={t.home} onMouseEnter={() => menu.hide(0)} className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500">
                  <BrandLockup />
                </Link>
                <nav aria-label={t.main} className="hidden items-center gap-0.5 lg:flex">
                  {navTabs.map((tab) => (
                    <NavTab
                      key={tab.id}
                      label={t.tabs[tab.id as keyof typeof t.tabs] ?? tab.label}
                      href={tab.href}
                      active={menu.open === tab.id}
                      onHover={() => menu.show(tab.id)}
                      onToggle={(pointer) => menu.press(tab.id, pointer)}
                      onOpenInto={() => menu.openInto(tab.id)}
                      buttonRef={(node) => {
                        buttons.current[tab.id] = node;
                      }}
                    />
                  ))}
                </nav>
              </div>

              <div className="flex items-center gap-1" onMouseEnter={() => menu.hide(0)}>
                {/* Wrapped, because the links' own display classes would beat "hidden". */}
                <span className="hidden lg:flex lg:items-center lg:gap-1">
                  <LanguageMenu />
                  <AccountLink variant="nav" />
                </span>
                <span className="hidden sm:block">
                  <SoftLink href={startHref} className="ml-1">
                    {t.start}
                  </SoftLink>
                </span>
                <button
                  ref={toggle}
                  type="button"
                  onClick={() => setMobileOpen(!mobileOpen)}
                  aria-expanded={mobileOpen}
                  aria-controls="mobile-menu"
                  aria-label={mobileOpen ? t.closeMenu : t.openMenu}
                  className="grid h-10 w-10 place-items-center rounded-[10px] text-neutral-950 transition-colors hover:bg-neutral-950/[0.05] group-data-[tone=dark]/nav:text-white group-data-[tone=dark]/nav:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-500 lg:hidden"
                >
                  {mobileOpen ? <CloseIcon /> : <MenuIcon />}
                </button>
              </div>
            </div>
          </GlassSurface>

          <MegaPanel
            open={menu.open}
            focusInto={menu.focusInto}
            onFocused={menu.focused}
            onTabOut={tabOut}
            onEnter={menu.cancel}
            onLeave={() => menu.hide()}
            onNavigate={menu.close}
          />
        </div>
        <MenuBackdrop visible={menu.open !== null} onClose={menu.close} />
        <MobileMenu open={mobileOpen} onClose={() => setMobileOpen(false)} posts={posts} />
      </header>
    </NavPostsProvider>
  );
}
