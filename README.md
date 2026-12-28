# Agentic Gingerbread

Hold the big red button, tell Santa your wildest idea, and watch him build it in gingerbread on his kitchen table, one piece at a time.

**Come and bake one: https://gingerbread-bdidx.sprites.app**

![A smiling ghost in a red bow tie waves from the roof of Baba Yaga's gingerbread hut](docs/hut.jpg)

**Watch the film, 39 seconds with sound: https://cdn.zig.computer/gingerbread/santas-gingerbread-house-03aaa3ca.mp4**

The film plays back real visits, drawn again frame by frame so that it runs smoothly. Faster stretches show their factor. The voice that makes the wishes is a computer's.

![A gingerbread octopus in a captain's hat pulls down a leaning lighthouse, on a gingham tablecloth in front of a fireplace](docs/kitchen.jpg)

Ask for a whale carrying a village on its back, or a city hanging upside down from a cloud. If you change your mind once you see it, just say so, with something like "make the roof chocolate" or "put that back". Once you're happy, set it out in the village for everybody to see. You can also bring a neighbor's creation back to your own table and see what you'd do with it.

![The village in the snow: a sleeping dragon wrapped around a castle, a teapot with a cottage inside and the Sydney Opera House, each with a name tag](docs/village.jpg)

At your first tap the fire starts to crackle. When the first piece lands, Santa puts on an old record and plays it once. The kitchen goes quiet while you talk. If you'd like it to stay quiet, tap "Turn the sound off" at the top right. The kitchen will remember next time, too.

It was built for [Hack-mas 2026](https://fly.io/hackmas), Fly.io's holiday hackathon, and it all lives on one [Sprite](https://sprites.dev).

## What happens when you let go of the button

1. Your voice goes to the Sprite, and from there to Deepgram, which turns it into words.
2. Santa thinks up the whole thing in simple shapes. He might start with a ball of gingerbread for the whale, cut out two fins and curl a rope of icing into a spout.
3. He sends a warm hello and starts setting it down piece by piece. The server checks the size and number of shapes, and your browser draws them as they arrive. A tower can lean as far as you please.
4. After a big bake, Santa steps back for a look. Your browser sends him a picture of the board from two angles so he can spot anything that needs mending. One undo takes back the whole wish, repairs and all.

## The two connectors

Santa needs two services, Deepgram for his ears and OpenRouter for his brain, and the Sprite reaches both through [Sprites connectors](https://docs.sprites.dev/connectors). Each connector holds its own key, so the Sprite never sees one, and there isn't a key anywhere in this repo or on the machine.

Baking costs real money, so Santa has a jar with 24 dollars in it. Before each call, the server sets money aside and puts the change back afterwards. Each day, from midnight Pacific time, Santa can spend 3 dollars on Opus for one visitor address and 6 dollars for everyone together. If the next call won't fit either share, or if fewer than 8 dollars remain in the jar, Sol takes over. Each address gets 4 dollars a day across all models. When the next wish won't fit, you can still visit the village and put your house on display. Santa still checks both names on its tag. When the jar runs out, Santa tells you he's out of flour. You can still wander around the village.

## The red door

Before we let anybody in, we asked 3 agents who had never seen the code to come by and play visitors. One of them wanted a sauna cabin with a red door, and had to ask for it 3 times. "Red it is!" said Santa, and he put a strip of red icing on a green door. Later he promised that it would be "red from top to bottom this time!" and the door stayed green.

Back then Santa had a list of parts to choose from. Today he can cut a door to any shape and mix the shade of red you ask for.

## What Santa remembers

The server keeps none of your recordings. It sends each one to Deepgram, and the words and any picture of the board to a model at OpenRouter, and those two have their own rules about what they keep. A house that you're still working on, along with what you said about it, stays for 60 days after your last visit. A house that you set out in the village stays there with the two names on its tag, so a nickname is a good idea.

The live database keeps your address so that one very hungry visitor can't eat up everybody's flour. The server clears old addresses when it starts and, at most once a day, when someone starts a house, makes a wish or posts to the village. Addresses usually go within three days but can stay longer while the Sprite sleeps.

Before an update we save a copy of the database in case we need to go back. We keep the last five copies, so they can hold older information.

## Try it at home

You need Node 26 or newer, and no keys. At home a stand-in plays Santa. He plays back real builds from `fixtures/builds`. Try typing "a whale" or "the Taj Mahal", then ask for a snowman or say "undo". He can’t hear you at home, so the microphone gives him a sample wish. The kitchen he builds in is the real one.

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
| `sculpt/` | how shapes and copies fit on the board |
| `rules/` | how to open the houses people made in the old kitchen |
| `server/` | the one small server: turns, houses, the village and the money jar, in SQLite |
| `scene/` | the kitchen, the light, the snow and every piece of candy, in Three.js |
| `web/` | the page and the words written on it, all in Santa's voice |
| `ops/` | the script that puts a new version on the Sprite |

The shapes and the messages that carry them are in [`docs/format2.md`](docs/format2.md).

## Who made it

Andrew Zigler had the idea and the name, picked the evening light, and decided how Santa talks. Claude and Codex wrote the code and checked each other's work.

## License

[MIT](LICENSE). The fonts and the libraries on the page have their own licenses, in `web/public/licences/`, and [`docs/credits.md`](docs/credits.md) says who made what.
