**New since 2.3.5:**
- A sound decoder in floating point that is lighter for the TV: *Audio CPU* in the full statistics shows it
- Fewer clock readings per frame, and a rumbling controller no longer fills the diagnostic log
- Repaired frames are no longer corrupt when Sunshine's packet size limit is below 1392
- Two new switches to try: *Prioritize picture on Wi-Fi* (on by default) and *Align thread clocks* (off by default)

**Which file?** `Moonlight-ForceGM.wgt` on Tizen 9 and newer, `Moonlight.wgt` on Tizen 5.5 to 8.

**Install 2.3.7** over the old app (settings and pairing normally stay), or next to the regular Moonlight app (pair your PC once).

Tested on a TV with Tizen 9 and on simulated TVs and hosts.
