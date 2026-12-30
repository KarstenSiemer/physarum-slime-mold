# A live stream with OBS

The app can play its scenes one after another without a person: the show without end
([ADR 0126](adr/0126-the-show-without-end.md)). The growing net of the view Nebula has its turn among them
([ADR 0130](adr/0130-the-growing-net-in-the-show.md)). OBS Studio opens the app itself and sends the picture to YouTube. No
window, no pointer and no monitor of that size is needed.

**Nobody has tested this whole chain yet.** The show ran in Chromium on a Mac. OBS, a Windows PC and YouTube did not run.
The values below come from the pages that are linked, read on 2026-12-24 and 2026-12-25. The names of the buttons in OBS come
from [its own list of texts](https://github.com/obsproject/obs-studio/blob/master/frontend/data/locale/en-US.ini).

## Once

1. Open YouTube Studio, then Create, then Go live. YouTube wants a verified channel, and the first time
   [it can take up to 24 hours](https://support.google.com/youtube/answer/2907883?hl=en).
2. Install OBS Studio from obsproject.com, version 33.0.2 or later. Since
   [that version](https://github.com/obsproject/obs-studio/releases/tag/33.0.2) a Browser source has WebGPU, on Windows
   only. Update the driver of the graphics card.
3. In OBS open Settings, then Video. Set Base and Output to 2560×1440, and FPS to 60.
4. Settings, Stream: choose YouTube and connect the account.
5. Settings, Output: the list **Output Mode** at the top says Simple. Choose **Advanced** there. More tabs come: open
   Streaming, and take the values of the table below.
6. Settings, Advanced (this is a page of its own in the list at the left): leave Browser Source Hardware
   Acceleration on, and turn on Automatically Reconnect.
7. In the app open the card **Video** (key V) and press **Copy address for OBS**. The two boxes above it, the names and the
   slow camera, are part of the address.
8. In OBS add a source of the kind Browser. Paste the address as the URL. Width 2560, height 1440. Leave "custom frame
   rate" off.
9. Mute the microphone and the sound of the desktop. The app has no sound.
10. Keep the computer from going to sleep and from a restart for updates.

| Setting           | Value                                              |
| ----------------- | -------------------------------------------------- |
| Encoder           | by the graphics card, see below                    |
| Rate control      | CBR, 24,000 Kbps                                   |
| Keyframe interval | 2 s                                                |
| Preset, tuning    | P6, High Quality, two passes at quarter resolution |
| Look-ahead        | off: it takes power from the simulation            |
| Colour            | 8 bit, Rec. 709                                    |

The encoder:

- **RTX 40 or 50:** NVIDIA NVENC AV1.
- **RTX 20 or 30:** NVIDIA NVENC HEVC, with the same 24,000 Kbps. These cards cannot make AV1.
- **If YouTube shows trouble with one of these:** NVIDIA NVENC H.264, with 34,000 Kbps.

The rates are [those of YouTube](https://support.google.com/youtube/answer/2853702?hl=en) for 1440p with 60 pictures per
second, and the rest follows [the guide of NVIDIA](https://www.nvidia.com/en-us/geforce/guides/broadcasting-guide/). The
line must carry 24 Mbit/s all the time, about 260 GB in a day. With less, stream 1080p with 12,000 Kbps
(H.264: 17,000), and set the source and the video to 1920×1080.

## The first stream

1. Look at the picture in OBS: it must show the scenes already.
2. At the lower right of OBS press **Manage Broadcast**. The window makes the stream at YouTube.
3. Give it a title. Set **Privacy** to **Unlisted**: only people with the link see it. Say whether it is made for kids.
4. Further down in the same window: leave **Enable Auto-start** on, and turn **Enable Auto-stop** off. With Auto-stop,
   YouTube ends the stream soon after the picture stops, so a short break of the line would end it.
5. Press **Create broadcast and start streaming**. If the window only made the stream, press **Start Streaming** in OBS.
6. Open YouTube Studio, then Create, then Go live. The stream shows there, and its link. Watch it on a phone.
7. Let it run for 30 minutes. Look for: a black picture, dropped frames in OBS, and mush in place of fine threads.
8. To end it, press **Stop Streaming** in OBS. With Auto-stop off, also press End stream in YouTube Studio.
9. Then a night, still Unlisted. Compare the memory of the graphics card at the start and at the end.
10. Only then make a stream with the Privacy **Public**.

## Good to know

- **A recording.** YouTube keeps a stream of [less than 12 hours](https://support.google.com/youtube/answer/6247592?hl=en) as
  a video. A longer one may leave nothing.
- **When the graphics card fails**, the show waits and loads the page again with the next scene: after 3 seconds the first time,
  after 150 seconds when it happens again within 10 minutes. A scene that ran at two such failures is left out until the
  page closes.
- **The browser itself can fail.** Then nothing in the page helps. Whether OBS loads the source again is not known.
- **Money.** The rules of YouTube for income are stricter than those for a stream:
  [repetitive content](https://support.google.com/youtube/answer/1311392?hl=en) does not earn. A silent show can count as that.
- **The growing net** says below its name that it is art and no simulation. Each time it has another start and the next of
  four palettes. It needs WebGPU. Where it cannot run, the show plays the other scenes and says nothing. Its size finds itself: it gets
  smaller when the graphics card is late, and an hour later it tries the larger one again. With **Full power** it starts
  as without it, and gets larger from round to round while the card has room.
- **Full power** in the app goes off when the graphics card fails. The app says so when somebody ends the show.
- **Options of the address.** `#show&names=off` shows no names and no texts of the circuit. `#show&camera=off` keeps the whole
  picture, and does not fly into the growing net. `#show&from=siege` starts with the scene Siege. The names for `from` are, in the order of the show: `closed-rim`,
  `siege`, `maze`, `three-networks`, `growing-net`, `silk`, `cyclones`, `city-paris`, `wide-weave` and `two-of-three`. With another word the
  show starts with the first one. The credit of a map always shows, since its license asks for it.

## If the Browser source is black or slow

Open the address in Chrome, press F11, and add a source of the kind Window Capture in OBS. The picture then has the size of the
monitor. Do not cover the window: Chrome can stop a page that nobody sees.
