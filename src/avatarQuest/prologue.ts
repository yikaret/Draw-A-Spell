export const AVATAR_QUEST_PROLOGUE = {
  title: 'The Road Ahead',
  speaker: 'The Old Sorcerer',
  portraitName: 'Sorcerer',
  flyover: {
    opening: 'The realm is wide, and news travels slowly.',
    journey: 'Ask the people you meet what they need.',
    arrival: 'Humble Village is counting on its winter grain.',
  },
  opening: 'Welcome to Humble Village. You’ve learned enough magic to travel as a Sorcerer. Out here, you’ll find out theory and practice differ greatly. Your enemies will show no mercy.\n\n' +
    'You gain Essence by discovering sites, defeating foes, and helping people. As you gain essence, your power will increase and you may meet a teacher or an order that speaks to your being. That is when you will discover what kind of Avatar of the Realm you really are.',
  choices: [
    {
      id: 'study',
      label: 'Where can I learn more about magic?',
      response: {
        before: 'The wizards of Cloud City spend their lives asking that question. Grandmaster Axela has students and correspondents all over the realm. If someone offers to introduce you, take them up on it. As one of my favorite philosophers said, "a good question will open more doors than a ',
        emphasis: 'vulgar display of power',
        after: '".',
      },
    },
    {
      id: 'protect',
      label: 'What if I want to protect people?',
      response: 'Ask the Sirian Templar at Holy Ground what it costs to keep a village safe. Courage is very agreeable in a speech. It acquires a different character at the end of a long watch, when everyone who asked you to stand it has gone to bed.',
    },
    {
      id: 'wander',
      label: 'Can I explore before I decide?',
      response: 'By all means. Ask the ferrymen which roads survived the rains. They get paid to arrive, which makes their advice unusually reliable. Leave the grand question of your destiny until you’ve crossed a river or two.',
    },
  ],
  farewell: "But for now, let's have you cut your teeth on something you can actually handle. Go see the Village Elder. I think they need a pest problem remedied. Classic work for a novice like yourself. Either way, if you can help, the people will remember and perhaps even reward you for assistance.",
  continueLabel: 'Meet the Village Elder',
} as const;
