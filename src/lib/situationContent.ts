// What each situation sounds like: the opening of the 60-second rep, and the
// example shown (and played) on its page. Written by us, always labelled as an
// example, never presented as a real user's words.
//
// SHARED FILE — keep byte-identical with mobile/src/lib/situationContent.ts
// (enforced by `npm run check-drift`).

export interface SituationContent {
  /** The moment, in one sentence. */
  scene: string;
  /** What the other person just said. Empty when it's the user's floor. */
  line: string;
  /** What to say out loud, in one short instruction. */
  task: string;
  example: { before: string; coach: string; after: string };
}

/** Keyed by situation slug. Every entry in SITUATIONS has one (unit-tested). */
export const SITUATION_CONTENT: Record<string, SituationContent> = {
  "ask-for-a-raise": {
    scene: "You're in your manager's office and the door is closed.",
    line: "So, what did you want to talk about?",
    task: "Ask for the raise.",
    example: {
      before: "So, I was kind of hoping we could maybe look at my salary at some point?",
      coach: "“Kind of”, “maybe”, “at some point”: three exits before your boss needed one. Name the number, give one result, then stop talking.",
      after: "I'd like to move to 95 thousand. The onboarding I rebuilt cut churn by a fifth.",
    },
  },
  "job-interview": {
    scene: "The interviewer closes your CV and looks up.",
    line: "Tell me about yourself.",
    task: "Give your first two sentences.",
    example: {
      before: "Well, I studied marketing, then I had an internship, and after that I sort of moved around a bit.",
      coach: "That's your CV read aloud, and they've got it in front of them. Start with what you do now and why it matters for this job.",
      after: "I run paid campaigns for a travel app, and last year I halved what we pay for a new customer. I want to do that somewhere bigger.",
    },
  },
  "speak-up-in-a-meeting": {
    scene: "Eight people, ten minutes left. The plan on the screen has a hole in it.",
    line: "Any thoughts before we move on?",
    task: "Make your point in one or two sentences.",
    example: {
      before: "Sorry, this might be a stupid question, but are we sure about the timing?",
      coach: "You said sorry before you'd done anything, and it hid a good point. Say the risk first, as a statement.",
      after: "The launch lands in the same week as the audit. I'd move it by a week.",
    },
  },
  "office-politics": {
    scene: "A colleague presented your work as theirs. You catch them by the coffee machine.",
    line: "Hey, that went well, didn't it?",
    task: "Raise it without a fight.",
    example: {
      before: "Yeah, great. Although it would be nice if people got credit for things around here.",
      coach: "“People” and “around here” let them off the hook, and they'll still feel stung. Say what happened and what you want next time.",
      after: "It did. The analysis was mine and my name wasn't on it. Next time I'd like to present that part.",
    },
  },
  "lead-a-tense-meeting": {
    scene: "Two people on your team have stopped looking at each other. The room is quiet.",
    line: "Fine. Whatever you decide.",
    task: "Name the tension and steer it.",
    example: {
      before: "Okay, let's all just calm down and move on to the next point.",
      coach: "“Calm down” makes people angrier, and “move on” parks the problem. Say what you see, then ask for one thing.",
      after: "That didn't sound fine. You two disagree about the deadline, so let's hear each side in one minute and then I'll decide.",
    },
  },
  "difficult-conversation": {
    scene: "Your flatmate has skipped the rent again. They're making tea.",
    line: "You look serious. What's up?",
    task: "Say the hard thing.",
    example: {
      before: "Oh, nothing really. I just wondered if you'd maybe had a chance to look at the rent thing?",
      coach: "You opened with “nothing really”, so it sounds optional. Say the fact, then what you need and by when.",
      after: "The rent's been late three months running, and I've been covering it. I need your half by Friday.",
    },
  },
  "meet-new-people": {
    scene: "A friend's party. You both reach for the same bowl of crisps.",
    line: "Ha, sorry. You go.",
    task: "Start the conversation.",
    example: {
      before: "Thanks. So, what do you do?",
      coach: "“What do you do” starts a form, not a chat. Use what you already share: this party, these people.",
      after: "I'm guarding these all night, so we should be friends. How do you know Maya?",
    },
  },
  "small-talk": {
    scene: "The lift stops between floors for a second. It's you and someone from another team.",
    line: "Long week, huh?",
    task: "Keep it going.",
    example: {
      before: "Yeah, tell me about it.",
      coach: "That's an echo, so there's nothing for them to pick up. Give one small detail, then ask about them.",
      after: "Very. I've eaten lunch at my desk four days in a row. What's kept you busy?",
    },
  },
  "listen-better": {
    scene: "Your friend drops into the chair opposite you.",
    line: "I think I'm going to quit. I just can't do it any more.",
    task: "Answer so they keep talking.",
    example: {
      before: "Have you tried talking to your boss? Or you could look for something internal.",
      coach: "They told you a feeling and got two solutions. Say back what you heard, then ask one question.",
      after: "That sounds like it's been building for a while. What happened this week?",
    },
  },
  "make-a-real-friend": {
    scene: "You've chatted with them after class for a month. You're both packing up.",
    line: "Right, see you next week!",
    task: "Suggest something specific.",
    example: {
      before: "Yeah! We should totally hang out sometime.",
      coach: "“Sometime” never arrives. Pick a thing and a day, so all they have to say is yes.",
      after: "Before you go: I'm trying the new ramen place on Thursday. Want to come?",
    },
  },
  "give-a-toast": {
    scene: "Someone taps a glass. Sixty faces turn to you.",
    line: "",
    task: "Say your opening line.",
    example: {
      before: "Hi everyone, um, for those who don't know me, I'm not great at speeches, so bear with me.",
      coach: "You used your best seconds to apologise. Skip yourself and drop us into one moment with them.",
      after: "The night Tom met Anna, he rang me at two in the morning to ask how you spell “fascinating”.",
    },
  },
  "pitch-an-idea": {
    scene: "You have your boss's attention until the coffee is ready.",
    line: "Okay, you've got one minute.",
    task: "Pitch it: the problem first.",
    example: {
      before: "So I've had this idea for an internal platform that would leverage a lot of our existing data.",
      coach: "“Platform” and “leverage” don't tell me what hurts. Start with the problem and a number, then your idea.",
      after: "Support answers the same ten questions four hundred times a week. I want two weeks to put those answers on the order page.",
    },
  },
  "tell-a-story": {
    scene: "Dinner with friends. There's a gap in the conversation.",
    line: "How was the trip, anyway?",
    task: "Tell it from the best moment.",
    example: {
      before: "It was good! We flew on the Monday, and then on Tuesday we sort of walked around.",
      coach: "“We flew on the Monday” is a calendar. Start where something goes wrong.",
      after: "So I'm standing in a Lisbon police station holding someone else's suitcase.",
    },
  },
  "hostile-questions": {
    scene: "You've just finished presenting. An arm goes up at the back.",
    line: "Isn't this exactly what failed last year?",
    task: "Answer without getting defensive.",
    example: {
      before: "No, that's not fair, last year was a completely different situation.",
      coach: "“Not fair” makes it a fight, and the room watches the fight. Grant what's true, then say what changed.",
      after: "It did fail last year, because we launched without the sales team. This time they've been in it since March.",
    },
  },
  "own-the-room": {
    scene: "Twelve people, laptops half closed. It's your meeting.",
    line: "",
    task: "Open it with your first line.",
    example: {
      before: "Okay, so, I think everyone's here, let me just share my screen, can you all see that?",
      coach: "The first thing they heard was admin. Say why they're in the room before you touch the screen.",
      after: "In half an hour we'll know whether we ship in May or in June. I need two decisions from you.",
    },
  },
  banter: {
    scene: "You walk in five minutes late, holding a coffee.",
    line: "Oh good, you found the building.",
    task: "Take the joke and send one back.",
    example: {
      before: "Yeah, sorry, sorry, the traffic was really bad.",
      coach: "You answered a joke with an apology, and it went flat. Agree with it and make it bigger.",
      after: "Third attempt. The first two buildings were very welcoming, though.",
    },
  },
};
