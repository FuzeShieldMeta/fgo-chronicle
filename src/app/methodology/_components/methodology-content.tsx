import type { ReactNode } from "react";
import type { FaqItem } from "~/app/_lib/json-ld";

export const methodologyFaqItems: readonly FaqItem[] = [
  {
    question: "How are FGO Global (NA) schedule dates estimated?",
    answer:
      "Most estimated dates are the Japanese release date plus two years. If a source already gives a Global estimate, we use that date without adding another two years.",
  },
  {
    question:
      "What is the difference between Official, Curated, and Projected dates?",
    answer:
      "Official dates come from Global release announcements. Curated dates are entered or adjusted by a curator to match NA pacing, and Projected dates are estimated from the Japanese schedule (+2 years).",
  },
  {
    question: "How does 330-pull pity work in the calculator?",
    answer:
      "Each 30 Saint Quartz multi-summon gives 11 rolls (10 plus 1 bonus), and every 10 single rolls also give 1 bonus roll. Hitting 330 rolls (900 SQ with no tickets) guarantees the rate-up 5-star Servant.",
  },
  {
    question: "Which resources are included in the forecast?",
    answer:
      "The forecast tracks Saint Quartz, fragments (7 fragments convert to 1 Saint Quartz when enabled), Summon Tickets, Holy Grails, and Crystallised Lores from events, logins, weekly Master Missions, monthly Mana Prism tickets, and story chapters. Paid-only banners are left out of your Free SQ balance.",
  },
];

export function MethodologyContent({
  headingLevel = 2,
  children,
}: {
  headingLevel?: 2 | 3;
  children?: ReactNode;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <>
      <p className="content-lead">
        We use the Japanese schedule to estimate the next two years of FGO
        Global. Global dates, event order and rewards can differ.
      </p>

      <section>
        <Heading>Schedule dates</Heading>
        <p>
          Most estimated dates are the Japanese release date plus two years. If
          a source already gives a Global estimate, we use that date without
          adding another two years.
        </p>
        <ul
          className="timeline-confidence-key"
          aria-label="Schedule confidence key"
        >
          <li data-status="OFFICIAL">
            <i aria-hidden="true" />
            <span>
              <strong>Official:</strong> Based on official Global release
              information.
            </span>
          </li>
          <li data-status="CURATED">
            <i aria-hidden="true" />
            <span>
              <strong>Curated:</strong> Entered or corrected by a curator. This
              does not mean the date is officially confirmed.
            </span>
          </li>
          <li data-status="JP_PROJECTED">
            <i aria-hidden="true" />
            <span>
              <strong>Projected:</strong> Estimated from the Japanese schedule
              (+2 years).
            </span>
          </li>
        </ul>
        <p>Curators check dates and rewards against the Global release.</p>
      </section>

      <section>
        <Heading>Rewards</Heading>
        <p>
          The forecast tracks Saint Quartz, fragments, Summon Tickets, Holy
          Grails and Crystallised Lores. Event and mission data can be
          incomplete, so some rewards may be missing or need review.
        </p>
        <p>
          Story progress and reward overrides affect what counts towards your
          balance. Select a resource tile to see what it includes and where the
          rewards come from.
        </p>
      </section>

      <section>
        <Heading>Your balance</Heading>
        <p>
          Enter your current resources and login progress in Balances. Select a
          date to plan summons. The forecast adds income and subtracts your
          planned spending from that day onwards. If you enable fragment
          conversion, seven fragments become one Saint Quartz.
        </p>
        <p>
          Your planner is saved in this browser. Clearing the site’s stored data
          can erase it. If you sign in with Google, your changes also save to
          your account so you can use the planner on other browsers and devices.
        </p>
      </section>

      <section>
        <Heading>Data sources</Heading>
        <ul className="content-source-list">
          <li>
            <a
              href="https://atlasacademy.io/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Atlas Academy ↗
              <span className="sr-only"> (opens in a new tab)</span>
            </a>{" "}
            provides game data for events, quests, missions, and Servants.
          </li>
          <li>
            <a
              href="https://fategrandorder.fandom.com/wiki/Fate/Grand_Order_Wikia"
              target="_blank"
              rel="noopener noreferrer"
            >
              Fate/Grand Order Wiki ↗
              <span className="sr-only"> (opens in a new tab)</span>
            </a>{" "}
            provides campaign details and rewards missing from the game data.
          </li>
        </ul>
        <p>
          Source links appear in event and reward details where available. The
          schedule updates through a daily import. Rewards marked Unreviewed
          still need checking.
        </p>
      </section>

      {children}

      <aside className="content-note">
        FGO Chronicle is an unofficial fan project. It is not affiliated with
        TYPE-MOON, Aniplex, Lasengle, or the source sites listed above.
      </aside>
    </>
  );
}
