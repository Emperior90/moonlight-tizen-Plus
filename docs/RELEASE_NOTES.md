**New since 2.3.7:**
- Fixes of the Moonlight streaming library and a clearer log when the TV refuses video
- The Add PC address field asks the keyboard not to autocorrect what you type
- The full statistics rewrite only the lines that changed, which should cost the TV less
- *Align thread clocks* is gone: on a TV the stream threads were at most 1.3 ms behind the main thread
- The guide has a section on the Video Settings, with a hint on frame pacing

**Which file?** `Moonlight-ForceGM.wgt` on Tizen 9 and newer, `Moonlight.wgt` on Tizen 5.5 to 8.

**Install 2.3.10** over the old app (settings and pairing normally stay), or next to the regular Moonlight app (pair your PC once).

Tested on simulated TVs and hosts; the statistics and the address field need a TV.
