<h1 align="center">
  <a href="https://splattershot.gurtt.net"><img src="docs/img/icon.svg" alt="" width="110"></a>
  <br>
  Splattershot
</h1>

<p align="center">Splatoon 2, recompiled to run in your browser. Ported by woahhcrackers and slqnt!</p>

<p align="center">
  <a href="https://splattershot.gurtt.net">Play</a> |
  <a href="#getting-in">Getting in</a> |
  <a href="#what-works">What works</a> |
  <a href="#whats-broken">What's broken</a> |
  <a href="#credits">Credits</a>
</p>

[![Inkopolis Square](docs/img/square.jpg)](https://splattershot.gurtt.net)

**Play it NOW!** https://splattershot.gurtt.net

This isn't an emulator and it isn't a video stream. The game's own code is recompiled to WebAssembly and the graphics go through WebGPU, so it all runs on your computer.

> [!IMPORTANT]
> You need your own copy of Splatoon 2. The game and keys are not in this repo, and please don't ask for them in the issues.

<p>
<img src="docs/img/canyon.jpg" width="32%" alt="Inking the ground in Octo Canyon">
<img src="docs/img/mission.jpg" width="32%" alt="Starting an Octo Canyon mission">
<img src="docs/img/results.jpg" width="32%" alt="Judd calling a Turf War">
</p>

## Getting in

You need a computer with Chrome or Firefox, and these files from your own Switch:

- Splatoon 2, as `.nsp` or `.xci`
- its update, same formats
- your `prod.keys`
- the DLC, if you have it

Open [the site](https://splattershot.gurtt.net), hit Play, pick your files under "Install game files" and let it copy. They stay in your browser, so you only do this once.

For online you need an account, which you can make on [splattershot.gurtt.net](https://splattershot.gurtt.net). If you just want the campaign, pick Offline and skip it.

Already have a save? "Import save" takes one from Eden, Citron, yuzu, Ryujinx, JKSV or Checkpoint. F1 opens the settings while you're in game.

It's a hungry page. Expect 4 to 5 GB of RAM, so close some tabs first.

## What works

| | |
|---|---|
| Inkopolis Square and the shops | Works, at 30 fps like on the Switch. 60 is in the settings as an experiment |
| Octo Canyon | Works, 60 fps on a decent PC |
| Octo Expansion | Playable, needs the DLC |
| Turf War online | Works. Tested with two players, a full 8 player match still needs testing |
| Controller, keyboard and mouse | Works, keys can be changed |
| Chromebooks | Not tested on a real one yet |

## What's broken

- It stutters the first time you see something new, because your browser has to build the shaders. It gets better the more you play
- The first start is slow for the same reason
- `.nsz` files don't work, turn them into `.nsp` first
- No WebGPU, no game. There's no WebGL version

If you hit something else, [make an issue](../../issues/new/choose).

## Credits

- woahhcrackers and [slqnt](https://github.com/slqntdevss) for the web port
- azlekayn and gigachadfr (Splattershot-online) for the PC recompilation it's built on
- [epoxy-tls](https://github.com/MercuryWorkshop/epoxy-tls) by Mercury Workshop, for getting online play through the browser

Splatoon belongs to Nintendo. This is a fan project and has nothing to do with them.
