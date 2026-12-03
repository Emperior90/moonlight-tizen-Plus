# Moonlight Plus

Moonlight Plus is an unofficial fork of [Moonlight Tizen](https://github.com/brightcraft/moonlight-tizen) by brightcraft. Like Moonlight Tizen, it streams games, programs or the whole desktop from your PC to a Samsung Smart TV, with [Sunshine](https://github.com/SunshineStream/Sunshine) on the PC. It is based on Moonlight Tizen 1.19.0 and adds settings that adapt to your TV, clearer messages and many fixes.

> [!NOTE]
>
> Moonlight Plus is not made or supported by the Moonlight Tizen project, the Moonlight project or Samsung. Please report problems with Moonlight Plus on the [issue tracker of this fork](https://github.com/Emperior90/moonlight-tizen-Plus/issues), not to Moonlight Tizen.

---

## Main improvements

- **A new interface for the TV:** large type, the state of each PC at a glance, box art that lights up the screen and favorites first ([screens](docs/GUIDE.md#the-screens-of-the-app)).
- **Optimal settings for this TV** in one button, and warnings that match its panel, decoder and network ([optimal settings](docs/GUIDE.md#optimal-settings-for-this-tv)).
- **Smoother video:** reworked frame pacing, faster error correction and fixes for freezes after packet loss.
- **Clear messages** instead of frozen or black pictures, e.g. which video format the TV rejected ([troubleshooting](docs/GUIDE.md#troubleshooting)).
- **Stream Menu** on Play/Pause or Select + Start: change the bitrate in a game, type text, send shortcuts and F1 to F12 to the PC, or shut it down ([Stream Menu](docs/GUIDE.md#stream-menu-and-app-menu)).
- **Statistics and diagnostics** that show whether the host, the network or the TV causes a problem ([statistics](docs/GUIDE.md#performance-statistics)).
- **Controllers:** Select and Start in the menus, rumble, mouse emulation, a button mapping and an input test ([controllers](docs/CONTROLLERS.md)).
- **Audio and languages:** surround sound with a lighter mode for the TV and a check of what reaches your soundbar (5.1 from the app plays on a Samsung S90C with the lighter mode; whether a soundbar gets all six channels one by one is still untested), and English, German, Spanish, French or Brazilian Portuguese ([audio](docs/GUIDE.md#audio), [soundbar](docs/GUIDE.md#surround-sound-with-a-soundbar), [languages](docs/GUIDE.md#language)).

What changed in each version, in short: [patch notes](docs/PATCH_NOTES.md). Every detail: [changelog](CHANGELOG.md).

![The PC list of Moonlight Plus, titled PCs: the focused PC "GAMING-PC" with one Running chip, the hints "OK Open" and "Options", a drawing of a PC that runs a game, and a row of PC cards that show their state (running, offline, unpaired, online) next to the Add PC card](docs/images/hosts.jpg)

![The app list of Moonlight Plus: the running game "Neon Drift" with its box art at the top right, a Running chip and the hint "OK Resume", the keys of the app menu and the button that quits the app on the PC in the header, and below a grid of box art tiles, the focused one with a white ring and a mint Running badge](docs/images/apps.jpg)

*Screenshots of a simulated TV with made-up PCs and generated box art.*

---

## Requirements

- **TV:** a Samsung Smart TV with Tizen 5.5 or newer (model year 2020 or later), including Tizen 10 of the models of 2026, which Moonlight Plus has not been tested on yet (see [Installation](#installation)). For the TVs of 2019 with Tizen 5.0, Moonlight Tizen points to [moonlight-tizen50](https://github.com/WMP/moonlight-tizen50), a separate community fork that Moonlight Plus has not tried.
- **Host:** a PC with [Sunshine](https://github.com/SunshineStream/Sunshine) and a GPU with a hardware video encoder.
- **Network:** the host PC on a cable, the TV on 5 GHz Wi-Fi or Ethernet. Most Samsung TVs have a 100 Mbps Ethernet port, so Wi-Fi allows higher bitrates.
- **Controller (optional):** see [Controllers](docs/CONTROLLERS.md).

---

## Installation

Download the file from the [releases page of this fork](https://github.com/Emperior90/moonlight-tizen-Plus/releases). Take the release marked *Latest*. Pre-releases are test builds. The [patch notes](docs/PATCH_NOTES.md) say what each version changed.

| Your TV | File |
|---|---|
| Tizen 9.0 or newer, including Tizen 10 (models of 2026) | `Moonlight-ForceGM.wgt` |
| Tizen 5.5 to 8.0 | `Moonlight.wgt` |

The ForceGM variant asks the TV for its Game Mode. Keep the *Ultra low latency mode* switch of the app off with it, also after an update of the TV to a newer Tizen version.

Tizen 10: in simulated tests the app behaves the same as on Tizen 9. Moonlight Plus has not been tested on a Tizen 10 TV yet. One owner of an S85H with Tizen 10 reported to Moonlight Tizen that with its regular file the stream ended without a picture, and that its ForceGM variant helped ([issue 126](https://github.com/brightcraft/moonlight-tizen/issues/126)).

Install the file with a method that works for Moonlight Tizen, e.g. **Apps2Samsung** (*Custom WGT File*) or **Tizen Studio**, as described in the [Installation Guide of Moonlight Tizen](https://github.com/brightcraft/moonlight-tizen/wiki/Installation-Guide). Its Docker method installs the regular Moonlight app from the image of Moonlight Tizen, not Moonlight Plus. The [guide](docs/GUIDE.md#installation) has the steps.

Moonlight Plus installs **next to** the regular Moonlight app, with its own settings and its own pairing. Pair your PC once on the first start, even if the regular Moonlight app is already paired.

---

## Documentation

- [Guide](docs/GUIDE.md): installation, the screens, the optimal settings, the Stream Menu, finding your bitrate, host settings, HDR, video settings, audio, performance statistics, System information, known limits and troubleshooting
- [Controllers](docs/CONTROLLERS.md): supported controllers, modes, buttons, controller type, rumble and mouse emulation
- [Patch notes](docs/PATCH_NOTES.md): what changed in each version, in short, with every detail in the [changelog](CHANGELOG.md)
- [Translating](docs/TRANSLATING.md): the languages of the app, the rules and the German, Spanish, French and Brazilian Portuguese glossaries for translators, and how to add a text or a language
- [Building](docs/BUILD.md): the build commands of the releases and everything that the build downloads, with its source

---

## Support

Open an issue on the [issue tracker of this fork](https://github.com/Emperior90/moonlight-tizen-Plus/issues/new/choose). Please add a photo of Settings → About → *System information*, your host GPU and the controller you use. The [troubleshooting section](docs/GUIDE.md#troubleshooting) of the guide explains the common messages.

---

## Development

- Build: [docs/BUILD.md](docs/BUILD.md) gives the commands of the releases and lists the SDKs and library sources that the build downloads; the [Development Guide of Moonlight Tizen](https://github.com/brightcraft/moonlight-tizen/wiki/Development-Guide) explains the setup. A release or development build of the `Dockerfile` needs `--build-arg REPO_OWNER=<owner> --build-arg REPO_NAME=<repo>`, the repository whose releases the in-app update check reads.
- Tests: `npm test --prefix tests` runs the tests without a TV (see [tests/README.md](tests/README.md)).
- Upstream: the workflow *Check upstream dependencies* (run it from the Actions tab) lists the changes of Moonlight Tizen, moonlight-common-c, ENet, Opus, libgamestream and Sunshine that are newer than the reviewed state in [dependency-baselines.json](.github/dependency-baselines.json), in one issue with compare links. That file records each upstream change as taken or skipped, with the reason.
- Contributing: see [CONTRIBUTING](.github/CONTRIBUTING.md).

---

## About Moonlight Tizen

Moonlight Tizen is a port of [Moonlight ChromeOS](https://github.com/moonlight-stream/moonlight-chrome), an open-source client for NVIDIA GameStream and Sunshine. Its history, as told in the README of Moonlight Tizen:

- It started as a WebAssembly port for Tizen TVs by the [Samsung Developers Forum](https://github.com/SamsungDForum/moonlight-chrome), which replaced the Native Client module with WebAssembly and used the Tizen WASM Player for hardware-accelerated video and audio (see their [article](https://developer.samsung.com/smarttv/develop/extension-libraries/webassembly/game-streaming-on-tizen-tv-with-wasm.html)).
- [KyroFrCode](https://github.com/KyroFrCode/moonlight-chrome-tizen) turned it into an installable Tizen application.
- In September 2023, brightcraft started a fork, which became the standalone repository [brightcraft/moonlight-tizen](https://github.com/brightcraft/moonlight-tizen), with a new logo, refactored code, updated libraries and many new features.

In November 2026, brightcraft announced in that README that 2026 is the final year of the active development of Moonlight Tizen, with a final update and a final announcement, perhaps in December. Moonlight Plus is maintained independently of Moonlight Tizen; it reviews every change of Moonlight Tizen and takes the fixes that apply to it (see *Upstream* under [Development](#development)).

To support the developer of Moonlight Tizen or to get help with the regular Moonlight app, see the [README of Moonlight Tizen](https://github.com/brightcraft/moonlight-tizen#readme).

---

## Privacy

Moonlight Plus has no analytics, telemetry, ads or accounts, and sends nothing to its developer. On its own it connects only to:

- **The PCs you add or that the scan finds**, for pairing and streaming: at their address, their name with `.local`, their local address and, if none of these answers, the public address of their network. The TV has no mDNS, so the lookup of the name with `.local` can reach the DNS server of your network. When pairing, the app tells the PC the model name of the TV as System information shows it (e.g. *Moonlight Plus (QE55S90CAT)*), never the name you gave the TV; GeForce Experience gets the placeholder *roth* that Moonlight clients have always sent.
- **Your local network**, at startup while the PC list shows, unless every PC in the list answered its first check at its own address (in the local network, or the address you entered for it, e.g. a DDNS name; not only at the public address of your network) and one of them is paired, and when you choose *Rescan network*: one HTTP request to port 47989 of every address of the /24 network of the TV (e.g. 192.168.1.1 to 192.168.1.254), to find PCs with Sunshine. The *Wake PC* dialog repeats this scan every 30 seconds while it waits for a PC, which may come back with a new address.
- **api.github.com (GitHub)**, at startup at most once a day after a check that worked (a failed one is tried once more 5 minutes later and again at the next start) and when you choose *Check for updates*, to read the latest release of this fork. GitHub sees the IP address of your network and the usual headers of the browser of the TV, such as its user agent, and no identifier of the TV or of you.
- **stun.moonlight-stream.org (the Moonlight project), UDP port 3478**, when the scan finds a new PC or a new address of a known PC, to learn the public IP address of your network (inherited from Moonlight).
- **Wake-on-LAN broadcasts** on your local network, only when you choose *Wake PC* or open an offline PC for which you turned on *Always wake this PC automatically*, and again every 10 seconds while the *Wake PC* dialog waits for the PC.

Where the TV has the Preview API of the Smart Hub (Samsung lists it for its TVs of 2016 to 2021), the background service of the Smart Hub tiles also serves the cached box art on port 8889 of the TV for the Smart Hub, which other devices on your network can reach as well. Settings, paired PCs, the pairing certificate and the box art stay on the TV: in the storage of the app, and the previews of the Smart Hub tiles in the shared documents folder of the TV, which the background service reads. *Delete PC* deletes the box art of that PC and the previews of its apps, unless another PC lists the same app; *Remove all PCs* (Settings → General) deletes all of them. The [diagnostic log](docs/GUIDE.md#diagnostic-log) and the report of the last session are kept in memory and shown on the screen; they leave the TV only if you photograph or share them. The log hides the keys, the public IP address of your network that the app learns from STUN or from the PC, and the MAC addresses; the local addresses and the addresses that you enter yourself stay. The privacy statement of GitHub applies to what GitHub receives.

---

## License

Moonlight Plus is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, version 3 of the License, which Moonlight Tizen uses as well. Moonlight Plus is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the [LICENSE](LICENSE) file for the full text.

- Moonlight Tizen: Copyright (C) brightcraft and the contributors of Moonlight Tizen
- Moonlight (moonlight-chrome, moonlight-common-c): Copyright (C) the Moonlight Game Streaming Project
- libgamestream of Moonlight Embedded: Copyright (C) 2015 Iwan Timmer
- The Tizen WebAssembly port of moonlight-chrome: Copyright (c) 2015 Samsung Electronics
- `wasm/platform/common.js`: Copyright (c) 2012 The Chromium Authors
- Moonlight Plus changes: Copyright (C) 2026 Emperior90, made with AI assistance
- Code ported from other forks of Moonlight Tizen: Portions Copyright (C) fidoboy, mmadej20, samirmartins, Diogo8500, waresz and the contributors of their forks

The third-party components and their licences, with the full licence texts, are listed in [wasm/static/licenses/THIRD-PARTY-NOTICES.txt](wasm/static/licenses/THIRD-PARTY-NOTICES.txt). This file and LICENSE are also inside the app package.

**Code from other projects:** Moonlight Plus contains code ported from the GPL-3.0 forks of Moonlight Tizen by [fidoboy](https://github.com/fidoboy/moonlight-tizen-ac3) (moonlight-tizen-ac3), [mmadej20](https://github.com/mmadej20/moonlight-tizen-modern) (moonlight-tizen-modern), [samirmartins](https://github.com/samirmartins/moonlight-tizen), [Diogo8500](https://github.com/Diogo8500/moonlight-tizen) and [waresz](https://github.com/waresz/moonlight-tizen) (each moonlight-tizen), and the order in which moonlight-common-c reports the reason of the PC for ending a stream from `host-termination.patch` of the Nightjar client (GPL-3.0). The source files and the notices name what comes from where.

**Source code:** each release links the commit it was built from, which is its source code. [docs/BUILD.md](docs/BUILD.md) lists the SDKs and the sources of the libraries that the build downloads.

**Known licence issue:** the build statically links OpenSSL 1.1.1d (OpenSSL/SSLeay licence) through the Samsung Emscripten ports, as Moonlight Tizen and the other Moonlight Tizen forks do. The FSF considers that licence incompatible with the GPL. Moving to a TLS library that is compatible with GPL-3.0 (OpenSSL 3 or mbedTLS) is planned.

---

## Credits

Moonlight Plus builds on Moonlight Tizen, the original project, on the work of its maintainer brightcraft and its contributors, and on everyone who made Moonlight Tizen possible. The [contributors of Moonlight Tizen](https://github.com/brightcraft/moonlight-tizen/graphs/contributors?all=1):

<a href="https://github.com/brightcraft/moonlight-tizen/graphs/contributors?all=1">
  <img src="https://contrib.rocks/image?repo=brightcraft/moonlight-tizen"/>
</a>

The special thanks of the README of Moonlight Tizen:

- [Moonlight Game Streaming Project](https://github.com/moonlight-stream) — for creating the core Moonlight implementation, adapting the NVIDIA GameStream protocol, and developing the Moonlight Chrome OS client. The project's open-source work made it possible to bring Moonlight streaming support to additional platforms and serves as the foundation for the entire Tizen port.
- [Samsung Developers Forum](https://github.com/SamsungDForum/moonlight-chrome) — for creating the first Tizen OS (WASM) adaptation based on the Moonlight Chrome OS client. Their work made Moonlight available on Samsung Smart TVs by integrating the client with Tizen's WASM environment, including video and audio playback through Tizen WASM Player, platform-specific adjustments, and the initial groundwork required for running Moonlight on Tizen devices.
- [KyroFrCode](https://github.com/KyroFrCode/moonlight-chrome-tizen) and its contributors — for further developing the Tizen implementation by introducing improvements such as a dedicated application build method, 1440p resolution support, a shortcut combo to stop the streaming session, and audio volume control using the remote. This codebase served as the starting point of Moonlight Tizen, which brightcraft later continued as a standalone repository.
- [OneLiberty](https://github.com/OneLiberty/moonlight-chrome-tizen) and its contributors — for expanding the Tizen implementation in their fork with features such as video codec selection, mouse emulation using the gamepad, Wake-on-LAN (WoL), a new IP address input mode, and other improvements. These changes served as a foundation that was later adapted, improved, and integrated into Moonlight Tizen.
- [toypoodlegaming](https://github.com/toypoodlegaming/moonlight-chrome-tizen) — for further expanding the functionality in their fork with features such as 5.1 and 7.1 surround sound configuration, performance statistics, and enhanced bitrate calculation. These changes served as a foundation that was later adapted, improved, and integrated into Moonlight Tizen.
- [eduardomozart](https://github.com/eduardomozart) — for contributing to the project with localization support featuring Tizen-first locale detection, HTTP subnet scanning, IPv6 and DNS hostname support, custom port support, Smart Hub Preview support, and build optimizations, along with numerous fixes and improvements that were further refined and integrated into the application.
- [fophillips](https://github.com/fophillips) — for contributing to the project by integrating the Web Audio backend implementation from [ruanformigoni](https://github.com/ruanformigoni) alongside the existing EMSS backend, with an Audio Backend selection setting for switching between the two renderers.

Translations of Moonlight Plus:

- German: translated for Moonlight Plus; about half of the texts are based on the German translation of [fidoboy's fork moonlight-tizen-ac3](https://github.com/fidoboy/moonlight-tizen-ac3) (GPL-3.0), rewritten in the informal *du*.
- Spanish: about 340 texts are based on the Spanish translation of [Moonlight Tizen](https://github.com/brightcraft/moonlight-tizen) by brightcraft (`wasm/static/locales/es-ES.json`, GPL-3.0), adapted to the terms of this app; the others are translated for Moonlight Plus.
- French: about 340 texts are based on the French translation of [fidoboy's fork moonlight-tizen-ac3](https://github.com/fidoboy/moonlight-tizen-ac3) (GPL-3.0), adapted to the terms of this app; the others are translated for Moonlight Plus.
- Brazilian Portuguese: from Moonlight Tizen (brightcraft and its contributors), completed for Moonlight Plus.
