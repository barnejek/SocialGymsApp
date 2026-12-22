// Situations people actually search for and share, plus the share payload.
//
// This is the reach layer: every entry is a landing page on the web app
// (/practice/<slug>), a quick-start on both pickers, and the link that travels
// with a shared result. Adult (romance) and persona-specific topics are left out
// on purpose: they never get a public page and never name themselves in a share.
//
// SHARED FILE — keep byte-identical with mobile/src/lib/share.ts
// (enforced by `npm run check-drift`).

import type { Topic, TopicId } from "./topics";

export type SituationGroup = "everyday" | "work" | "stage";

export interface Situation {
  /** URL segment. Never rename a published slug — shared links point at it. */
  slug: string;
  topicId: TopicId;
  group: SituationGroup;
  /** Short imperative, used on chips, cards and page headings. */
  title: string;
  /** One line in the visitor's words. */
  line: string;
}

export const SITUATION_GROUPS: Array<{ id: SituationGroup; label: string }> = [
  { id: "work", label: "At work" },
  { id: "everyday", label: "Everyday" },
  { id: "stage", label: "In front of people" },
];

export const SITUATIONS: Situation[] = [
  // work
  { slug: "ask-for-a-raise", topicId: "salary-negotiation", group: "work", title: "Ask for a raise", line: "Name the number, then hold the silence." },
  { slug: "job-interview", topicId: "interview-presence", group: "work", title: "Answer in a job interview", line: "\"Tell me about yourself\" without rambling." },
  { slug: "speak-up-in-a-meeting", topicId: "speaking-up", group: "work", title: "Speak up in a meeting", line: "Land one clear point and stop." },
  { slug: "office-politics", topicId: "office-politics", group: "work", title: "Handle office politics", line: "Say what you want without making enemies." },
  { slug: "lead-a-tense-meeting", topicId: "leading-a-tense-meeting", group: "work", title: "Lead a tense meeting", line: "Name the tension, then get to a decision." },
  // everyday
  { slug: "difficult-conversation", topicId: "difficult-conversations", group: "everyday", title: "Have a difficult conversation", line: "Say the hard thing without starting a fight." },
  { slug: "meet-new-people", topicId: "meeting-new-people", group: "everyday", title: "Meet someone new", line: "Get through the first 60 seconds." },
  { slug: "small-talk", topicId: "small-talk", group: "everyday", title: "Make small talk", line: "Turn dead air into an easy chat." },
  { slug: "listen-better", topicId: "active-listening", group: "everyday", title: "Listen so people feel heard", line: "Stop fixing. Ask one level deeper." },
  { slug: "make-a-real-friend", topicId: "deepening-a-friendship", group: "everyday", title: "Turn an acquaintance into a friend", line: "Get past small talk and make a plan." },
  // stage
  { slug: "give-a-toast", topicId: "the-toast", group: "stage", title: "Give a toast", line: "Ninety seconds, one story, a clean ending." },
  { slug: "pitch-an-idea", topicId: "pitching-an-idea", group: "stage", title: "Pitch an idea", line: "Problem, idea, proof, ask, in two minutes." },
  { slug: "tell-a-story", topicId: "telling-a-good-story", group: "stage", title: "Tell a good story", line: "Hook, one vivid detail, landing." },
  { slug: "hostile-questions", topicId: "hostile-qa", group: "stage", title: "Answer hostile questions", line: "Stay warm when the question isn't." },
  { slug: "own-the-room", topicId: "owning-the-room", group: "stage", title: "Open to a room", line: "A strong first line to a small group." },
  { slug: "banter", topicId: "humor-and-banter", group: "stage", title: "Take a joke and send one back", line: "Playful, never sharp." },
];

/** The quick-starts on the landing page. The first one is also the example that plays there. */
export const FEATURED_SLUGS = [
  "ask-for-a-raise",
  "difficult-conversation",
  "job-interview",
  "meet-new-people",
];

export const featuredSituations: Situation[] = SITUATIONS.filter((s) =>
  FEATURED_SLUGS.includes(s.slug)
).sort((a, b) => FEATURED_SLUGS.indexOf(a.slug) - FEATURED_SLUGS.indexOf(b.slug));

export const situationBySlug = (slug: string | undefined): Situation | null =>
  SITUATIONS.find((s) => s.slug === slug) ?? null;

export const situationForTopic = (id: TopicId): Situation | null =>
  SITUATIONS.find((s) => s.topicId === id) ?? null;

/**
 * The one name a situation goes by, everywhere: gym, history, results, links.
 * Skills without a public page (dating) keep the name they came with.
 */
export const titleForTopic = (topicId: string | null | undefined, fallback: string): string =>
  SITUATIONS.find((s) => s.topicId === topicId)?.title ?? fallback;

// ── Share payload ────────────────────────────────────────────────────────────

export interface ShareInput {
  topic: Topic;
  goldenRule: string | null;
  /** Public web origin, e.g. "https://example.com". Empty = no link. */
  siteUrl: string;
}

export interface SharePayload {
  /** Headline on the card. Generic for private topics. */
  headline: string;
  rule: string | null;
  text: string;
  url: string;
}

/**
 * What leaves the app when someone taps Share. Privacy rules:
 *  - custom scenarios, speeches and dating topics are never named;
 *  - the scenario text and transcripts are never included;
 *  - scores are never included, not even the gain between tries.
 */
export const buildShare = ({ topic, goldenRule, siteUrl }: ShareInput): SharePayload => {
  const situation = situationForTopic(topic.id);
  const base = siteUrl.replace(/\/+$/, "");
  const path = situation ? `/practice/${situation.slug}` : "/";
  const rule = goldenRule?.trim() || null;
  const headline = situation?.title ?? "A conversation that matters";
  const what = situation
    ? `I rehearsed "${situation.title.toLowerCase()}" out loud with an AI coach.`
    : "I rehearsed a conversation that matters out loud with an AI coach.";
  return {
    headline,
    rule,
    text: rule ? `${what} My takeaway: “${rule}”` : what,
    url: base ? `${base}${path}?utm_source=share` : "",
  };
};
