# Stadium Show

A mixed-reality concert for the Meta Quest 3, built for AME 551 (XR Experiences). Pick up your real guitar, put on the headset, and play to a sold-out stadium. You stand on stage with a full band while tens of thousands of fans react to the music. The headset cuts your real guitar and hands out of the virtual scene, so you can see what you're playing, as you play along to a backing track of your choice.

**Play it:** https://shaughnshank.github.io/ShaughnessyAME551/ 

Order of operations:
- Strap on your guitar
- Plug into your amp and dial in the tone you'd like
- Put on the Quest 3 headset
- Open the link in the Quest browser
- Load your MP3 files into the game
- Select "Enter VR"
- Select what song you'd like to play
- Jam out! The stadium will react dynamically to the music!

Built with [three.js](https://threejs.org/) and WebXR as a single page (`index.html`), hosted on GitHub Pages.

## What's in it

- **Guitar view:** the Quest 3's depth sensor finds your real guitar (and the hands on it) and shows it through the virtual stadium. With hand tracking, the cutout follows the guitar between your hands.
- **A stadium crowd:** about 25,000 fans on the field and in the stands. They sway in quiet parts, jump on the beat in loud ones, and hold up phone lights in mellow songs. Two crowd surfers get passed toward the stage during the most intense moments.
- **A band that plays along:** a drummer, a singer with a handheld mic, and a bassist. They play in time with the song and idle between songs. The tempo is measured from the music as it plays.
- **Music-reactive show:** moving-head lights, LED screens, colored washes and drifting haze all follow the song's loudness and beat.
- **Stadium sound:** the music comes from stage monitors and delay towers out in the crowd, each spatialized and delayed by distance, with stadium reverb. Recorded crowd cheers welcome each song, rise and fall with it, and roar at the end.
- **Special effects:** flame cannons along the front of the stage and fireworks over the crowd, fired from a console beside you.

## Controls (Meta Quest 3)

The game is designed to be played with **hands only**: put the controllers down and hold your guitar. Controllers also work if you pick them up.

| Action | How |
|---|---|
| Press a menu or screen button | Point at it with your hand and **pinch** quickly. A ray and cursor show where you're pointing. Long pinches, like holding a pick, are ignored. |
| Fire pyro or fireworks | **Touch** the PYRO or FIREWORKS button on the console at your right hand side. |
| Move around the stage | Walk and turn in your room. With controllers, the left stick moves and the right stick turns. |

### Getting started

1. Open the site in the Quest browser. To use your own songs, add them first (see [Adding songs](#adding-songs)).
2. Press **ENTER VR** and allow the permissions the browser asks for.
3. In the lobby, choose a song, turn **Guitar view** on or off, and press **Play** to start the song and drop onto the stage.

### On stage

- **Stage monitor:** the screen at the front edge of the stage, ahead of you. It shows the song and how far in you are. Press the progress bar to jump to a point, **Play/Pause** to control the song, and **Next song** to play a random other song from your list.
- **Effects console:** the stand at your right hand. **PYRO** fires the flame cannons and **FIREWORKS** launches a fireworks show. Each touch fires once; take your hand away to fire again.

## Adding songs

- **Your own songs:** on the page (before entering VR), press **Music**, then **Add songs**, and pick audio or video files (MP3, M4A, WAV, MP4…). They're saved in the browser, so they're still there next time. File pickers can't open inside VR, so add songs on the page first.

- Base game ships with "Torn Flesh" by Karl Casey @ White Bat Audio, which is kindly provided royalty free!

## Credits

- **Music:** "Torn Flesh" (royalty-free industrial metal) by Karl Casey @ White Bat Audio
- **Libraries:** [three.js](https://threejs.org/) r160, with [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) and [Playwright](https://playwright.dev/) for testing
- Created by Michael Shaughnessy for AME 551 using Claude Opus 5.5 and threeJS.
