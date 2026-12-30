'use strict';

// Curated starter word bank grouped conceptually for balanced difficulty and fun drawings.
const DEFAULT_WORDS = [
  // Animals
  'cat', 'dog', 'elephant', 'giraffe', 'penguin', 'dolphin', 'octopus', 'butterfly',
  'kangaroo', 'flamingo', 'crocodile', 'hedgehog', 'turtle', 'shark', 'jellyfish',
  'peacock', 'panda', 'owl', 'frog', 'snail', 'whale', 'bat', 'lobster', 'chameleon',
  'squirrel', 'beaver', 'camel', 'zebra', 'monkey', 'parrot',

  // Food & Drink
  'pizza', 'burger', 'sushi', 'taco', 'pancake', 'waffle', 'donut', 'cupcake',
  'ice cream', 'popcorn', 'pretzel', 'avocado', 'pineapple', 'watermelon', 'banana',
  'strawberry', 'broccoli', 'carrot', 'cheese', 'spaghetti', 'cookie', 'croissant',
  'coffee', 'milkshake', 'lemonade', 'lollipop', 'watermelon slice',

  // Everyday Objects
  'umbrella', 'bicycle', 'guitar', 'piano', 'scissors', 'hammer', 'toothbrush',
  'backpack', 'glasses', 'telescope', 'compass', 'hourglass', 'lantern', 'candle',
  'camera', 'headphones', 'microphone', 'envelope', 'key', 'lock', 'magnet', 'balloon',
  'trophy', 'crown', 'mirror', 'ladder', 'wheelbarrow', 'bucket', 'teapot', 'zipper',

  // Nature & Weather
  'rainbow', 'volcano', 'waterfall', 'tornado', 'lightning', 'snowflake', 'cactus',
  'mushroom', 'sunflower', 'palm tree', 'island', 'mountain', 'glacier', 'campfire',
  'forest', 'comet', 'eclipse', 'desert', 'ocean wave', 'pinecone',

  // Places, Vehicles & Fantasy
  'castle', 'lighthouse', 'windmill', 'igloo', 'pyramid', 'bridge', 'rocket',
  'submarine', 'helicopter', 'hot air balloon', 'skateboard', 'roller coaster',
  'sailboat', 'train', 'tractor', 'ambulance', 'dragon', 'unicorn', 'mermaid',
  'wizard', 'pirate', 'robot', 'astronaut', 'ghost', 'vampire', 'superhero',
  'treasure chest', 'magic wand', 'ninja', 'knight',

  // Actions, Sports & Concepts
  'basketball', 'soccer', 'bowling', 'archery', 'surfing', 'fishing', 'camping',
  'painting', 'juggling', 'dancing', 'sleeping', 'sneezing', 'swimming', 'yawning',
  'birthday cake', 'snowman', 'scarecrow', 'kite', 'boomerang', 'yo-yo', 'domino',
  'chess', 'dice', 'puzzle', 'snowman', 'fireworks', 'traffic light', 'treehouse',
  'sandcastle', 'ferris wheel', 'parachute', 'anchor', 'boomerang', 'compass',
  'stethoscope', 'megaphone', 'feather', 'diamond', 'shield', 'sword',
];

// Deduplicate case-insensitively while preserving order.
const UNIQUE_WORDS = [];
const seen = new Set();
for (const word of DEFAULT_WORDS) {
  const key = word.toLowerCase();
  if (!seen.has(key)) {
    seen.add(key);
    UNIQUE_WORDS.push(word);
  }
}

module.exports = {
  DEFAULT_WORDS: UNIQUE_WORDS,
};
