// Every word on the page is Santa's. The lines marked with a number are approved word for word.
// The others are written in the same voice; another model edited them on December 26.

export const SANTA = {
  // on the leaf
  title: 'What shall we build?',
  titleUnder: 'The oven’s warm and the icing bag is full.',
  hello: 'Ho ho, hello there! Tell me about the house you’re picturing, and I’ll get the gingerbread out.',
  helloBack: 'Well, look who’s back! Your house is right where you left it. What shall we do to it next?',
  yours: 'Your house so far',
  broughtTitle: 'A house from the village',
  yoursUnder: (pieces: number) =>
    pieces === 1 ? 'That’s one piece, and the icing’s still wet.' : `That’s ${pieces} pieces, and the icing’s still wet.`,
  landing: (part: string) => `Here comes the next bit: ${part}`,
  youSaid: (words: string) => `You said: ${words}`,
  thinking: 'Hold on, I’m just finding my glasses.',
  waiting: 'I heard you! Let me finish this bit first.',
  justSound: 'Let me see if I got all that.',
  slept: (span: string) => `You caught me dozing by the oven there! I’d nodded off for ${span}.`,

  // the button
  hold: 'Hold this and tell Santa', // approved
  asking: 'Your browser has a question for you',
  ready: 'Now hold this and talk to me',
  hearing: 'I’m listening! Let go to send',
  closing: 'Got it, thank you!',
  help: 'You can hold the space bar while you talk, and let go when you’re done. Or press Enter to start and press it again when you’re done.',
  space: 'The space bar works just as well.',
  closed: 'The flour’s all gone',
  stop: 'That’s plenty for now, Santa',

  // the typing line
  writeLabel: 'Or write it down for me',
  writeSend: 'Send it',

  // hints
  micReady: 'Wonderful, now I can hear you. Hold the button down again and tell me all about it.',
  micNone: 'I don’t think your browser is letting me use the microphone. You can write to me instead, and I’ll read it by the fire.',
  tap: 'Oh, that was quick! Keep the button held down while you talk, and let go when you’ve finished.',

  // trouble
  deaf: 'Oh dear, I didn’t catch all of that. One of the elves has the big mixer going and it’s awfully loud in here. Would you hold the button down and tell me again, a little closer this time?', // 7
  broke: 'My oven’s gone cold on me, and I’m sorry about that. Your house is safe right where you left it. Let me get the fire going again, and then ask me one more time.', // 8
  flour: 'Well, you’ve all kept me so busy that we’ve gone through every last bag of flour at the North Pole! I can’t bake any new houses for now, but the lights are still on in the village and you’re welcome to wander around as long as you like.', // 9
  noPicture: 'I’m afraid your browser can’t show you my kitchen table. Tell me what to bake anyway, and I’ll set it out in the village for you to see.',

  // the tour
  tour: [
    {
      title: 'Come on in!',
      text: 'Ho ho, hello there! Come on in and shake the snow off your boots. I’ve got a kitchen full of gingerbread and nobody to bake for until you tell me what you’d like. Hold down the big red button, tell me all about the house you’re picturing, and let go when you’ve finished talking.', // 1
      next: 'What happens then?',
    },
    {
      title: 'Watch the table',
      text: 'Now keep an eye on the table, because this is my favorite part. The pieces come floating down while I ice them together, and I’ll turn the board around so you can see what I’m fussing with. If you change your mind about something just say so, and I’ll happily eat the evidence.', // 2
      next: 'And if I get stuck?',
    },
    {
      title: 'If you get stuck',
      text: 'If you ever get stuck, have a look in my pantry book down there. It has every wall and gumdrop I keep in the house, along with a few ideas from folks who visited before you. When yours is finished we’ll set it out in the village with all the others.', // 3
      next: 'Let’s bake something',
    },
  ],
  tourSkip: 'I know my way around, thanks', // approved
  tourName: 'Santa shows you around',

  // the book
  book: 'Santa’s Pantry Book', // approved
  bookUnder: 'Everything I’ve got in the kitchen, and you’re welcome to all of it.', // approved
  bookCover: 'Have a look inside if you’re stuck',
  bookClose: 'Close the book',
  bookTap: 'Tap anything on these shelves and I’ll tell you how to ask for it.',
  could: 'You could say:',
  ideasTitle: 'Things folks have asked me',
  ideas: [
    'Could you make it look a little haunted, but friendly?', // approved
    'I’d like the house my grandparents had, with the blue door.', // approved
    'Put a snowman out front who looks like he’s waiting for the bus.', // approved
    'I want a crooked cottage for two mice, and the chimney should lean.', // approved
    'More gumdrops. No, more.', // approved
    'Surprise me, Santa!',
  ],
  howTitle: 'How I do it',
  how: 'I’m an agent, and my kitchen runs on one little Sprite at Fly.io. The Deepgram connector helps me hear you, and the OpenRouter connector helps me think. Those connectors mind the keys for me, so I don’t keep any in the kitchen. I check each piece against the rules of gingerbread before it goes on the board, and if it won’t stand up I try it another way. We drew up our plans before December 26, but we didn’t write a line of code until that morning.',

  // the village
  toVillage: 'The village',
  village: 'The village',
  villageUnder: 'Welcome to the village! Every one of these houses was dreamed up by somebody who sat right about where you’re sitting now. If you take a shine to one, I’ll bring a copy back to the table and you can tell me what you’d do with it.', // 10
  villageEmpty: 'It’s nothing but fresh snow out here so far. Yours could be the very first house in the village!',
  villageBroke: 'The snow’s come down so hard that I can’t see the village from here. Give it a minute, and then have another look.',
  villageMore: 'Walk a little further',
  villageLeave: 'Back to the kitchen',
  bring: 'Bring this one to my table', // approved
  bringing: 'I’m carrying it over',
  brought: (name: string, by: string) => `Here’s ${name}, fresh from the village. ${by} did a lovely job on it, so go on and tell me what you’d change.`,
  putBack: 'Bring back the house I had before',
  isBack: 'There we are, I had it in the cupboard the whole time.',
  by: (name: string) => `by ${name}`,
  report: 'This one isn’t nice, Santa',
  reported: 'Thank you for telling me. I’ll go and have a look at it.',

  // setting it out
  setOut: 'Set it out in the village', // approved
  setOutUnder: 'It’ll stand in the snow with all the others, where anybody can come by and see it. I’ll read both names over before I put them on the tag.',
  houseName: 'What’s the house called?',
  builderName: 'And who should I say built it? A nickname is just fine.',
  setOutNo: 'Not just yet',
  setOutBusy: 'I’m putting my coat on',
  setOutDone: (name: string) => `I’ve set ${name} out in the snow and lit the lamp beside it. It looks right at home there.`,
  newBoard: 'Start on a fresh board',
  fresh: 'I’ve put your other house up in the cupboard and brought out a nice clean board. What are we building this time?',
} as const

export function span(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 2) return 'a minute'
  if (minutes < 60) return `${minutes} minutes`
  const hours = Math.round(minutes / 60)
  if (hours < 2) return 'an hour'
  return hours < 48 ? `${hours} hours` : `${Math.round(hours / 24)} days`
}
