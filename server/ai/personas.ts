import { personalities, type Personality } from '../bots/strategy.ts'

// Table banter. Bots keep their deterministic decision policy. The model only ever writes the words, ahead of time.
export const BANTER_EVENTS = ['shake', 'reveal', 'steal', 'stealWin', 'stealLoss', 'win', 'lose', 'bluffTruth', 'bluffLie'] as const
export type BanterEvent = typeof BANTER_EVENTS[number]
export const BANTER_MAX = 140
export const SOUND_TOKEN = '{sound}'
export type Persona = { name: Personality; voice: string; quirk: string }
export type BanterBook = Record<Personality, Record<BanterEvent, string[]>>

export const personas: Persona[] = [
  { name: 'Hoarder', voice: 'possessive and dramatic; speaks of "my collection"', quirk: 'treats every gift on the table as already theirs' },
  { name: 'Chaos Uncle', voice: 'loud, rambling, gleefully reckless', quirk: 'blames the eggnog for every decision' },
  { name: 'Detective', voice: 'dry noir narrator who deduces everything', quirk: 'keeps a mental case file on each parcel' },
  { name: 'Opportunist', voice: 'smooth, flattering salesperson', quirk: 'compliments a victim right before taking their gift' },
]
export const bluffEvents: BanterEvent[] = ['bluffTruth', 'bluffLie']

const lines = (...values: string[]) => values
export const cannedBanter: BanterBook = {
  Hoarder: {
    shake: lines('Mine, mine, probably mine.', 'I am merely testing my future property.'),
    reveal: lines('Into the collection you go.', 'Finally, something worthy of my shelf.'),
    steal: lines('That belongs in my collection.', 'Hand it over, it is already mine.'),
    stealWin: lines('Added to the collection.', 'Another treasure safely hoarded.'),
    stealLoss: lines('My collection weeps tonight.', 'Thief! That was mine in spirit.'),
    win: lines('A fine collection wins again.', 'I always knew my shelf was the best.'),
    lose: lines('I demand a recount of my shelf.', 'My collection deserved better.'),
    bluffTruth: lines('One of those sounded like ' + SOUND_TOKEN + '. Mine, obviously.'),
    bluffLie: lines('Definitely heard ' + SOUND_TOKEN + '. Do not bother checking.'),
  },
  'Chaos Uncle': {
    shake: lines('Rattle it like you mean it!', 'This is a terrible idea and I love it.'),
    reveal: lines('Ha! I have no idea what that is!', 'The eggnog says that is a good one.'),
    steal: lines('I have a terrible idea.', 'Nobody stop me, I am stealing!'),
    stealWin: lines('Chaos wins again!', 'Blame the eggnog, I certainly do.'),
    stealLoss: lines('Rigged! Obviously rigged!', 'The eggnog made me do it.'),
    win: lines('Chaos prevails, as foretold!', 'I do not know how, but I won!'),
    lose: lines('That was my plan all along. Honest.', 'Someone spiked the eggnog.'),
    bluffTruth: lines('Swear on the eggnog, I heard ' + SOUND_TOKEN + '.'),
    bluffLie: lines('It was totally ' + SOUND_TOKEN + '. Probably. Maybe not.'),
  },
  Detective: {
    shake: lines('Interesting. Very interesting.', 'The evidence rattles back.'),
    reveal: lines('Just as the case file predicted.', 'The plot thickens, and so does the box.'),
    steal: lines('The clues are starting to add up.', 'I have deduced it is the better gift.'),
    stealWin: lines('Case closed.', 'Elementary. The gift is mine.'),
    stealLoss: lines('A temporary setback in the investigation.', 'Someone tampered with the evidence.'),
    win: lines('Case closed, winner identified.', 'The culprit is me. The winner, that is.'),
    lose: lines('I will be reopening this case.', 'The evidence was misleading.'),
    bluffTruth: lines('My notes say ' + SOUND_TOKEN + '. I trust my notes.'),
    bluffLie: lines('A detective never lies, and it was ' + SOUND_TOKEN + '.'),
  },
  Opportunist: {
    shake: lines('Such a lovely parcel you have chosen.', 'Mind if I just listen in?'),
    reveal: lines('Wonderful, simply wonderful. Hold it carefully.', 'A fine gift. Enjoy it while it lasts.'),
    steal: lines('What a lovely gift you have there.', 'Charming choice, may I borrow it forever?'),
    stealWin: lines('Thank you ever so much.', 'A pleasure doing business.'),
    stealLoss: lines('You drive a hard bargain.', 'Keep it. For now.'),
    win: lines('Everyone is a winner, but I am winner-er.', 'Pleasure doing business, all.'),
    lose: lines('Congratulations. I will remember this.', 'A good deal for you, today.'),
    bluffTruth: lines('Between us, it sounded like ' + SOUND_TOKEN + '. You are welcome.'),
    bluffLie: lines('Trust me, friend, it was ' + SOUND_TOKEN + '.'),
  },
}
export const personaNames: readonly Personality[] = personalities
