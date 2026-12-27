# Agentic Gingerbread

Hold the big red button, tell Santa about the gingerbread house you're picturing, and watch him build it on his kitchen table, one piece at a time.

**Come and bake one: https://gingerbread-bdidx.sprites.app**

![A gingerbread castle with two waffle cone towers, on a gingham tablecloth in front of a fireplace](docs/kitchen.jpg)

Ask for a lighthouse with peppermint stripes, or a chalet with three snowmen in the yard. If you change your mind once you see it, just say so, with something like "make the roof chocolate" or "put that back". Once you're happy, set your house out in the village for everybody to see. You can also bring a neighbor's house back to your own table and see what you'd do with it.

![The village: a row of gingerbread houses in the snow, each with a name tag](docs/village.jpg)

It was built for [Hack-mas 2026](https://fly.io/hackmas), Fly.io's holiday hackathon, and it all lives on one [Sprite](https://sprites.dev).

## What happens when you let go of the button

1. Your voice goes to the Sprite, and from there to Deepgram, which turns it into words.
2. The words go to a language model that has been told it is Santa. It answers with a jolly sentence or two and a list of building orders, like "a round tower here" and "gumdrops along that ridge".
3. A plain set of rules checks each order. Walls have to stand on something and icicles have to hang from something, and one piece can't sit in the middle of another. An order that almost fits gets nudged into place, and one that can't work is left in the pantry, and Santa tells you which one it was.
4. Every piece that passes goes straight to your browser and drops onto the table. The first one usually lands about three seconds after you let go, long before Santa has finished thinking about the yard.

The model only writes orders. The rules decide what ends up on the table, and the kitchen draws it.

## The two connectors

Santa needs two services, Deepgram for his ears and OpenRouter for his brain, and the Sprite reaches both through [Sprites connectors](https://docs.sprites.dev/connectors). Each connector holds its own key, so the Sprite never sees one, and there isn't a key anywhere in this repo or on the machine.

Baking costs real money, so there is a jar with 24 dollars in it, and some of that is saved for January, when the judges come by. The server sets the price of a call aside before making it, and puts the change back afterwards. When the day's share is gone a smaller model takes over, and when the jar is empty Santa tells you that he's out of flour, though you can still wander around the village.

## The red door

Before we let anybody in, we asked 3 agents who had never seen the code to come by and play visitors. One of them wanted a sauna cabin with a red door, and had to ask for it 3 times. "Red it is!" said Santa, and he put a strip of red icing on a green door. Later he promised that it would be "red from top to bottom this time!" and the door stayed green.

The pantry list that Santa works from had the name and the size of every part and left out the colors. Now it says how each part looks, and there's a red door on it. Santa also knows how big things can get before he promises you a mouse as tall as a lamp post, and when a piece won't stick he tells you which one.

## What Santa remembers

The server keeps none of your recordings. It sends each one to Deepgram, and the words to a model at OpenRouter, and those two have their own rules about what they keep. A house that you're still working on, along with what you said about it, stays for 60 days after your last visit. A house that you set out in the village stays there with the two names on its tag, so a nickname is a good idea. The address you came from is kept for two or three days, only so that one very hungry visitor can't eat up everybody's flour. If you tell Santa that a house isn't nice, he keeps that note with your address on it, so that nobody can send the same note three times.

## Try it at home

You need Node 26 or newer, and no keys. At home a stand-in plays Santa. Whatever you ask for first, he bakes you the same little cottage, and after that he knows a few words, like snowman and fence, and "make the roof chocolate". He can't hear you, so it's best to type your wish. The kitchen he builds in is the real one.

```sh
npm install
npm run dev
```

Then open the address that it prints, usually http://localhost:5173. Houses that you bake at home are gone when you stop the program.

`npm test` checks the types and runs the tests.

## Where things are

| Folder | What's in it |
| --- | --- |
| `agent/` | Santa: what he's told, how his orders are read, and the two connectors |
| `rules/` | what fits on what, in centimeters, with nothing drawn |
| `server/` | the one small server: turns, houses, the village and the money jar, in SQLite |
| `scene/` | the kitchen, the light, the snow and every piece of candy, in Three.js |
| `web/` | the page and the words written on it, all in Santa's voice |
| `ops/` | the script that puts a new version on the Sprite |

A full house of 250 pieces takes 49 draws and about 76,000 triangles, and a phone that still can't keep up gets a lighter kitchen with half the draws. We counted that in a browser on a server, and nobody has timed it on a real phone yet.

The way that orders and answers are written down is in [`docs/format.md`](docs/format.md).

## Who made it

Andrew Zigler had the idea and the name, picked the evening light, and decided how Santa talks. Claude and Codex wrote the code and checked each other's work. The sketches are from Christmas Eve, and the first commit came 3 minutes after midnight on December 26, Pacific time.

## License

[MIT](LICENSE). The fonts and the libraries on the page have their own licenses, in `web/public/licences/`, and [`docs/credits.md`](docs/credits.md) says who made what.
