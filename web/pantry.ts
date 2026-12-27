// The parts with the names that people say. This file goes when rules/parts.ts brings its own list.
// Each part has one thing that a person could say with it.

export interface Shelf {
  title: string
  parts: [name: string, say: string][]
}

export const SHELVES: Shelf[] = [
  {
    title: 'Walls',
    parts: [
      ['plain wall', 'Give it four plain walls and keep it cozy.'],
      ['gable wall', 'I want a tall gable wall at the front.'],
      ['stepped front', 'Can the front go up in steps, like the houses in Amsterdam?'],
      ['pretzel logs', 'Build the walls out of pretzel logs, like a cabin.'],
      ['round tower', 'Put a round tower on the right corner.'],
      ['leaning chimney', 'Give it a chimney that leans a little.'],
    ],
  },
  {
    title: 'Roofs',
    parts: [
      ['almond slices', 'Cover the roof in almond slices.'],
      ['ginger shingles', 'I would like ginger shingles on the roof.'],
      ['chocolate squares', 'Change the roof to chocolate squares.'],
      ['wheat thatch', 'Make it a thatched roof, the shaggy kind.'],
      ['candy button tiles', 'Tile the whole roof with candy buttons.'],
      ['waffle cone', 'Put a waffle cone on top of the tower.'],
    ],
  },
  {
    title: 'Windows and doors',
    parts: [
      ['sugar window', 'Put a sugar window on each side of the door.'],
      ['round window', 'I want a round window up high, above the door.'],
      ['shuttered window', 'Give the side windows green shutters.'],
      ['arched door', 'It needs an arched door, just big enough for a mouse.'],
      ['red door', 'Give it a red door with an icing wreath.'],
      ['barn door', 'Put a big barn door on the front for the reindeer.'],
    ],
  },
  {
    title: 'Light',
    parts: [
      ['fairy lights', 'String fairy lights all the way around.'],
      ['sugar lantern', 'Hang a sugar lantern beside the door.'],
      ['birthday candle', 'Stand a birthday candle in the yard.'],
      ['lamp post', 'Put a lamp post by the path.'],
      ['hearth glow', 'Make it look like somebody lit the fire inside.'],
    ],
  },
  {
    title: 'Icings',
    parts: [
      ['piped shells', 'Pipe icing shells down all the corners.'],
      ['loops', 'Draw loops of icing across the front.'],
      ['long drips', 'Hang long icicles along the edge of the roof.'],
      ['deep snow', 'Cover the yard in deep snow.'],
      ['curls', 'Add a few icing curls beside the window.'],
      ['red icing', 'Do the trim in red icing.'],
    ],
  },
  {
    title: 'Sweets',
    parts: [
      ['lemon gumdrop', 'Put lemon gumdrops along the ridge.'],
      ['cherry gumdrop', 'Set a cherry gumdrop on the very top.'],
      ['lime gumdrop', 'Line the path with lime gumdrops.'],
      ['orange gumdrop', 'Put an orange gumdrop on every corner.'],
      ['plum gumdrop', 'I would love some plum gumdrops around the door.'],
      ['peppermint', 'Put a big peppermint above the door.'],
      ['candy cane', 'Make an arch out of two candy canes.'],
      ['candy buttons', 'Sprinkle candy buttons over the front wall.'],
      ['pretzel', 'Hang a pretzel over the door, like a bakery.'],
      ['marshmallow', 'Stack some marshmallows next to the house.'],
      ['cinnamon stick', 'Leave a pile of cinnamon sticks by the wall for firewood.'],
      ['licorice twist', 'Frame the door with licorice twists.'],
      ['chocolate pebbles', 'Lay a path of chocolate pebbles to the door.'],
      ['sugar pearls', 'Dot sugar pearls along the edge of the roof.'],
    ],
  },
  {
    title: 'Figures',
    parts: [
      ['ginger baker', 'Put a ginger baker by the front door.'],
      ['mouse, red scarf', 'There should be a mouse with a red scarf on the roof.'],
      ['snowman', 'Put a snowman out front who looks like he’s waiting for the bus.'],
      ['pine tree', 'Plant a pine tree on each side.'],
      ['snowy tree', 'Plant three snowy trees behind the house.'],
      ['pretzel fence', 'Run a pretzel fence along the front.'],
    ],
  },
]

export const PARTS: string[] = SHELVES.flatMap((shelf) => shelf.parts.map(([name]) => name))
