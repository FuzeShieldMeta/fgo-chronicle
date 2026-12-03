import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "How FGO Chronicle handles local browser storage, optional Google sign-in, cloud sync, and privacy-friendly analytics.",
  alternates: {
    canonical: "/privacy",
  },
  openGraph: {
    url: "/privacy",
    title: "Privacy policy",
    description:
      "How FGO Chronicle handles local browser storage, optional Google sign-in, cloud sync, and privacy-friendly analytics.",
  },
};

export default function PrivacyPage() {
  return (
    <main className="content-page">
      <header className="content-app-bar">
        <Link
          className="content-brand"
          href="/"
          aria-label="FGO Chronicle home"
        >
          <span className="timeline-brand-mark" aria-hidden="true" />
          <span>FGO Chronicle</span>
        </Link>
        <Link className="content-back-link" href="/">
          Open planner
        </Link>
      </header>

      <article className="content-main">
        <h1>Privacy policy</h1>
        <p className="content-lead">
          FGO Chronicle is a free, ad-free, unofficial fan project for
          Fate/Grand Order Global. It is not affiliated with TYPE-MOON, Aniplex,
          or Lasengle.
        </p>

        <section>
          <h2>Local browser storage</h2>
          <p>
            No account is required to use FGO Chronicle. By default, your
            starting balances, saved summon plans, reward preferences, wishlist
            items, and timeline display settings are stored locally in your
            browser using <code>localStorage</code>.
          </p>
          <p>
            Because this data stays on your device unless you sign in, clearing
            site data or resetting your browser will remove your local planner.
            You can export or restore a JSON backup at any time from Settings.
          </p>
        </section>

        <section>
          <h2>Optional Google sign-in and cloud sync</h2>
          <p>
            If you choose to sign in with Google to sync your planner across
            browsers or devices, Google sends an account-specific identifier and
            your primary email address during sign-in.
          </p>
          <p>
            FGO Chronicle stores only an internal user ID, Google&apos;s
            account-specific identifier, a login session, and your synced
            planner state (balances, summon plans, reward preferences, and
            wishlist) in PostgreSQL. It does <strong>not</strong> save your
            email address, Google display name, profile photo, or Google access
            tokens.
          </p>
          <p>
            FGO Chronicle does not request access to Google Drive, Gmail,
            contacts, calendars, or any other Google services.
          </p>
        </section>

        <section>
          <h2>Analytics</h2>
          <p>
            FGO Chronicle uses Vercel Analytics to collect privacy-friendly,
            aggregate pageview metrics to help maintain and improve the site.
            There are no ad trackers, behavioural profiles, or third-party
            advertising cookies.
          </p>
        </section>

        <section>
          <h2>Data deletion and contact</h2>
          <ul className="content-source-list">
            <li>
              <strong>Local data:</strong> Clear site data for{" "}
              <code>fgochronicle.com</code> in your browser settings at any
              time.
            </li>
            <li>
              <strong>Google access:</strong> Sign out from Settings → Account
              and sync, and revoke FGO Chronicle from your{" "}
              <a
                href="https://myaccount.google.com/permissions"
                target="_blank"
                rel="noopener noreferrer"
              >
                Google Account third-party access settings
              </a>
              .
            </li>
            <li>
              <strong>Synced cloud data:</strong> To request deletion of your
              synced planner record or ask any privacy questions, email{" "}
              <a href="mailto:support@fgochronicle.com">
                support@fgochronicle.com
              </a>
              .
            </li>
          </ul>
        </section>
      </article>
    </main>
  );
}
