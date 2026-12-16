export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  hidden: boolean;
}

/** Trophies (stored in the global save). */
export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_ride', name: 'First Ride', desc: 'Possess your first host.', hidden: false },
  { id: 'hopper', name: 'Body Hopper', desc: 'Hop straight from one host into another 10 times.', hidden: false },
  { id: 'three_stars', name: 'Triple Twinkle', desc: 'Earn all three stars in one level.', hidden: false },
  { id: 'homeward', name: 'Homeward Bound', desc: 'Repair the saucer and finish the story.', hidden: false },
  { id: 'all_stars', name: 'Constellation', desc: 'Earn every star in every level.', hidden: false },
  { id: 'solver', name: 'Lateral Thinker', desc: 'Find every alternative solution.', hidden: false },
  { id: 'wardrobe', name: 'Full House', desc: 'Possess every kind of host in Fizzwick.', hidden: false },
  { id: 'animals', name: 'Animal Magnetism', desc: 'Possess the lion, the dog, the pigeon and the guinea pig.', hidden: false },
  { id: 'fashion', name: 'Fashion Icon', desc: 'Own 10 costumes.', hidden: false },
  { id: 'postcards_all', name: 'Postmaster General', desc: 'Find every hidden postcard.', hidden: false },
  { id: 'chaos_gold', name: 'Agent of Chaos', desc: 'Earn gold in a Chaos challenge.', hidden: false },
  { id: 'daily3', name: 'Daily Disaster', desc: 'Finish the daily Chaos challenge 3 days in a row.', hidden: false },
  { id: 'busted', name: 'Busted!', desc: 'Get caught and thrown out of a host.', hidden: true },
  { id: 'panic', name: 'Mass Hysteria', desc: 'Send five people screaming at once.', hidden: true },
  { id: 'shock', name: 'Shock Therapy', desc: 'Zap an innocent bystander.', hidden: true },
  { id: 'boo10', name: 'Professional Haunter', desc: 'Scare ten people as the ghost.', hidden: true },
  { id: 'encore', name: 'Encore!', desc: 'Draw six watchers to one show.', hidden: true },
  { id: 'sticky', name: 'Sticky Fingers', desc: 'Pick five pockets.', hidden: true },
  { id: 'heavy', name: 'Heavy Lifting', desc: 'Throw ten heavy things.', hidden: true },
  { id: 'conga10', name: 'Conga Line', desc: 'Lead a conga of 8 dancers.', hidden: true },
  { id: 'roar', name: 'King of Fizzwick', desc: 'Scare 5 people with one roar.', hidden: true },
  { id: 'striker', name: 'Ding Ding Ding', desc: 'Ring the high striker bell.', hidden: true },
];
