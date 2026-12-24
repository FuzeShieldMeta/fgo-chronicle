import { ContentAppBar } from "~/app/_components/content-app-bar";
import { buildPageMetadata } from "~/app/_lib/site";

export const metadata = buildPageMetadata({
  title: "Privacy Policy, Local Storage & Sync",
  description:
    "How FGO Chronicle handles local browser storage, optional Google sign-in for cloud sync, and privacy-friendly Vercel Analytics without ad tracking.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <main className="content-page">
      <ContentAppBar />

      <div className="content-sheet-wrap">
        <article className="content-sheet">
          <header className="sheet-header">
            <div className="sheet-header-titles">
              <h1>Privacy policy</h1>
            </div>
          </header>
          <div className="sheet-prose">
            <p className="content-lead">
              FGO Chronicle is a free, ad-free, unofficial fan project for
              Fate/Grand Order Global. It is not affiliated with TYPE-MOON,
              Aniplex, or Lasengle.
            </p>

            <section>
              <h2>Local browser storage</h2>
              <p>
                No account is required to use FGO Chronicle. By default, your
                starting balances, saved summon plans, reward preferences,
                wishlist items, and timeline display settings are stored locally
                in your browser using <code>localStorage</code>.
              </p>
              <p>
                Because this data stays on your device unless you sign in,
                clearing site data or resetting your browser will remove your
                local planner. You can export or restore a JSON backup at any
                time from Settings.
              </p>
            </section>

            <section>
              <h2>Optional Google sign-in and cloud sync</h2>
              <p>
                If you choose to sign in with Google to sync your planner across
                browsers or devices, Google sends an account-specific identifier
                and your primary email address during sign-in.
              </p>
              <p>
                FGO Chronicle stores only an internal user ID, Google&apos;s
                account-specific identifier, a login session, and your synced
                planner state (balances, summon plans, reward preferences, and
                wishlist) in PostgreSQL. It does <strong>not</strong> save your
                email address, Google display name, profile photo, or Google
                access tokens.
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
                aggregate pageview metrics to help maintain and improve the
                site. There are no ad trackers, behavioural profiles, or
                third-party advertising cookies.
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
                  <strong>Google access:</strong> Sign out from Settings → Data
                  and sync → Cloud sync → Manage account, and revoke FGO
                  Chronicle from your{" "}
                  <a
                    href="https://myaccount.google.com/permissions"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Google Account third-party access settings{" "}
                    <span aria-hidden="true">↗</span>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  .
                </li>
                <li>
                  <strong>Synced cloud data:</strong> To request deletion of
                  your synced planner record or ask any privacy questions, email{" "}
                  <a href="mailto:support@fgochronicle.com">
                    support@fgochronicle.com
                  </a>
                  .
                </li>
              </ul>
            </section>
          </div>
        </article>
      </div>
    </main>
  );
}
