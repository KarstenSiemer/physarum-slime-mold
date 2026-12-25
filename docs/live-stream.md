# A live stream with OBS

The app can play its scenes one after another without a person: the show without end
([ADR 0126](adr/0126-the-show-without-end.md)). OBS Studio opens the app itself and sends the picture to YouTube. No
window, no pointer and no monitor of that size is needed.

**Nobody has tested this whole chain yet.** The show ran in Chromium on a Mac. OBS, a Windows PC and YouTube did not run.
The values below come from the pages that are linked, read on 2026-12-24.

## Once

1. Open YouTube Studio, then Create, then Go live. YouTube wants a verified channel, and the first time
   [it can take up to 24 hours](https://support.google.com/youtube/answer/2907883?hl=en).
2. Install OBS Studio from obsproject.com, version 33.0.2 or later. Since
   [that version](https://github.com/obsproject/obs-studio/releases/tag/33.0.2) a Browser source has WebGPU, on Windows
   only. Update the driver of the graphics card.
3. In OBS open Settings, then Video. Set Base and Output to 2560×1440, and FPS to 60.
4. Settings, Stream: choose YouTube and connect the account.
5. Settings, Output, Advanced, Streaming: take the values of the table below.
6. Settings, Advanced: leave Browser Source Hardware Acceleration on, and turn on Automatically Reconnect.
7. In the app open the card **Video** (key V) and press **Copy address for OBS**. Names of the scenes and Slow camera are
   part of the address.
8. In OBS add a source of the kind Browser. Paste the address as the URL. Width 2560, height 1440. Leave "custom frame
   rate" off.
9. Mute the microphone and the sound of the desktop. The app has no sound.
10. Keep the computer from going to sleep and from a restart for updates.

| Setting           | Value                                                                    |
| ----------------- | ------------------------------------------------------------------------ |
| Encoder           | NVIDIA NVENC AV1. If YouTube shows trouble: NVENC H.264 with 34,000 Kbps |
| Rate control      | CBR, 24,000 Kbps                                                         |
| Keyframe interval | 2 s                                                                      |
| Preset, tuning    | P6, High Quality, two passes at quarter resolution                       |
| Look-ahead        | off: it takes power from the simulation                                  |
| Colour            | 8 bit, Rec. 709                                                          |

The rates are [those of YouTube](https://support.google.com/youtube/answer/2853702?hl=en) for 1440p with 60 pictures per
second, and the rest follows [the guide of NVIDIA](https://www.nvidia.com/en-us/geforce/guides/broadcasting-guide/). The
line must carry 24 Mbit/s all the time, about 260 GB in a day. With less, stream 1080p with 12,000 Kbps, and set the source
and the video to 1920×1080.

## The first stream

1. Set the stream to **Unlisted** and let it run for 30 minutes. Watch it on a phone.
2. Look for: a black picture, dropped frames in OBS, and mush in place of fine threads.
3. Then a night, still Unlisted. Compare the memory of the graphics card at the start and at the end.
4. Only then make it public.

## Good to know

- **A recording.** YouTube keeps a stream of [less than 12 hours](https://support.google.com/youtube/answer/6247592?hl=en) as
  a video. A longer one may leave nothing.
- **Auto-stop** of YouTube ends a stream soon after the picture stops. For a stream over night turn it off, or a short break
  of the line ends the stream.
- **When the graphics card fails**, the show waits and loads the page again with the next scene: after 3 seconds the first time,
  after 150 seconds when it happens again within 10 minutes. A scene that ran at two such failures is left out until the
  page closes.
- **The browser itself can fail.** Then nothing in the page helps. Whether OBS loads the source again is not known.
- **Money.** The rules of YouTube for income are stricter than those for a stream:
  [repetitive content](https://support.google.com/youtube/answer/1311392?hl=en) does not earn. A silent show can count as that.
- **Options of the address.** `#show&names=off` shows no names, `#show&camera=off` keeps the whole picture, and
  `#show&from=siege` starts with the scene Siege. The credit of a map always shows, since its license asks for it.

## If the Browser source is black or slow

Open the address in Chrome, press F11, and add a source of the kind Window Capture in OBS. The picture then has the size of the
monitor. Do not cover the window: Chrome can stop a page that nobody sees.
