import { NotificationBell } from "@/features/notification";
import { auth } from "@/lib/auth";
import Image from "next/image";
import Link from "next/link";
import { HeaderAuthButton } from "./header-auth-button";
import { systemSettingRepo } from "@/entities/system-setting";
import { HeaderNavLinks } from "./header-nav-links";
import { HeaderSwitch } from "./header-switch";

export async function MainHeader() {
  const session = await auth();
  const settings = await systemSettingRepo.getSettings();
  const actions = (
    <>
      <Link
        aria-label="Tìm kiếm"
        className="p-1.5 text-gray-800 hover:text-new-coral transition"
        href="/explore"
      >
        <svg
          className="w-5 h-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          viewBox="0 0 24 24"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
        </svg>
      </Link>
      {session?.user && (
        <>
          <NotificationBell variant="customer" />
          <Link
            aria-label="Tài khoản của tôi"
            className="w-9 h-9 flex items-center justify-center rounded-full border border-gray-300 text-gray-700 hover:text-new-coral transition"
            href="/dashboard"
          >
            <span aria-hidden className="material-symbols-outlined text-lg">
              person
            </span>
          </Link>
        </>
      )}
      <HeaderAuthButton isAuthenticated={!!session?.user} />
    </>
  );

  const inner = (
    <header
      className="w-full relative z-50 bg-new-track"
      data-purpose="site-header"
    >
      <div className="page-x">
        <div className="flex h-[74px] items-center justify-between rounded-b-xl bg-white px-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
          <Link className="flex items-center" href="/">
            <Image
              alt="Roamly Logo"
              className="h-10 w-auto object-contain"
              height={724}
              priority
              src="/logo.png"
              width={2172}
            />
          </Link>
          <Link
            className="hidden md:flex w-[400px] items-center gap-3 text-sm text-new-paragraph"
            href="/explore"
          >
            <span aria-hidden className="material-symbols-outlined text-xl">
              search
            </span>
            Điểm đến, hoạt động...
          </Link>
          <div className="hidden lg:flex items-center gap-8">
            <Link
              className="flex items-center gap-3"
              href={`mailto:${settings.contactEmail}`}
            >
              <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-new-teal-cta text-white">
<span aria-hidden className="material-symbols-outlined" style={{ fontSize: 16 }}>mail</span>
</span>
              <span className="text-xs leading-tight text-new-paragraph">
                Email
                <b className="block text-sm text-new-title">
                  {settings.contactEmail}
                </b>
              </span>
            </Link>
            <Link
              className="flex items-center gap-3"
              href={`tel:${settings.contactPhone.replace(/[^+\d]/g, "")}`}
            >
              <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-new-teal-cta text-white">
<span aria-hidden className="material-symbols-outlined" style={{ fontSize: 16 }}>call</span>
</span>
              <span className="text-xs leading-tight text-new-paragraph">
                Gọi cho chúng tôi
                <b className="block text-sm text-new-title">
                  {settings.contactPhone}
                </b>
              </span>
            </Link>
          </div>
        </div>
        <div className="flex h-[86px] items-center justify-between">
          <HeaderNavLinks />
          <div className="flex items-center space-x-4 lg:space-x-5">
            {actions}
          </div>
        </div>
      </div>
    </header>
  );

  const home = (
    <header
      className="w-full relative z-50 page-x bg-new-hero-bg"
      data-purpose="site-header"
    >
      <div className="flex items-center justify-between h-20">
        <Link className="flex items-center" data-purpose="brand-logo" href="/">
          <Image
            alt="Roamly Logo"
            className="h-10 w-auto object-contain"
            height={724}
            priority
            src="/logo.png"
            width={2172}
          />
        </Link>

        <HeaderNavLinks />

        <div
          className="flex items-center space-x-4 lg:space-x-5"
          data-purpose="header-actions"
        >
          <Link
            aria-label="Tìm kiếm"
            className="p-1.5 text-gray-800 hover:text-new-coral transition"
            href="/explore"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              viewBox="0 0 24 24"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
            </svg>
          </Link>

          {session?.user && (
            <>
              <NotificationBell variant="customer" />
              <Link
                aria-label="Tài khoản của tôi"
                className="w-9 h-9 flex items-center justify-center rounded-full border border-gray-300 text-gray-700 hover:text-new-coral transition"
                href="/dashboard"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.5 20.25a7.5 7.5 0 0115 0v.75H4.5v-.75z"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                  />
                </svg>
              </Link>
            </>
          )}

          <HeaderAuthButton isAuthenticated={!!session?.user} />
        </div>
      </div>
    </header>
  );

  return <HeaderSwitch home={home} inner={inner} />;
}
