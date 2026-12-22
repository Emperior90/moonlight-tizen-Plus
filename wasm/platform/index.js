// Initialize global variables and constants
var tvCapabilities = detectTvCapabilities(); // Detect the model, panel, HDR support and Tizen version of the TV (tv_profile.js), with fallbacks for every API that fails
var appInfo = safeTvCall('application information', function() {
  return tizen.application.getAppInfo();
}, { id: '', packageId: '', name: 'Moonlight', version: '' }); // Retrieve the application information
var platformVer = tvCapabilities.platformVer; // Device platform version
var modelSeries = tvCapabilities.modelSeries; // Device model series
var modelName = tvCapabilities.modelName; // Device model name
var modelGroup = tvCapabilities.modelCode; // Device model group
var is4kPanel = tvCapabilities.is4k; // Whether the device has a 4K panel
var is8kPanel = tvCapabilities.is8k; // Whether the device has an 8K panel
var maxSupportedWidth = tvCapabilities.maxWidth; // Width of the highest resolution the resolution menu offers
var maxSupportedHeight = tvCapabilities.maxHeight; // Height of the highest resolution the resolution menu offers
var isHdrCapable = tvCapabilities.isHdr; // Whether the device supports HDR
var wasmPlayerFeatures = tvCapabilities.wasmPlayer; // Whether the WASM player offers the Ultra Low Latency mode that the game mode asks for
var wasmPlayerReport = tvCapabilities.wasmPlayerReport; // Version and features of the WASM player, only shown
var tvFirmware = tvCapabilities.firmware; // Firmware version of the TV and where it came from, only shown
var videoDecoderProbe = tvCapabilities.videoDecoders; // Answers of the browser about the video codecs of the WASM player, only shown and used for hints
// Log the firmware of the TV and the report of its WASM player once per start, so that the diagnostic log ties a problem
// to a software version of the TV (System information shows both as well)
console.log('%c[index.js]', 'color: green;', 'TV firmware: ' + (tvFirmware.version ? tvFirmware.version + ' (' + tvFirmware.source + ')' : 'Unknown') +
  ', WASM player: ' + JSON.stringify(wasmPlayerReport));
var hosts = {}; // Hosts is an associative array of NvHTTP objects, keyed by server UID
var isHostOpening = false; // Prevents concurrent hostChosen executions, initial value is false
var isHostsLoaded = false; // Indicates if IndexedDB has finished loading hosts
var isSubnetScanFinished = false; // Indicates if the initial subnet scan has completed
var isStartupUiShown = false; // Whether restoreUiAfterWasmLoad() showed the hosts after the start, initial value is false
var threadPoolFill = null; // Promise of the loading of the threads that a stream needs (fillThreadPool()), initial value is null
var activePolls = {}; // Hosts currently being polled. An associated array of polling IDs, keyed by server UID
var pollGenerations = {}; // Number of the latest start of the polling of each host, keyed by server UID
var hostStatusChecks = {}; // The first request of the latest start of the polling of each host (beginBackgroundPollingOfHost()), which decides whether a stored host is online, keyed by server UID
var hostChoiceWait = null; // The host that was chosen while its state was still unknown (hostChosen()), as { host }, or null
var appGridGeneration = 0; // Number of the latest build of the app grid (showApps()), whose box art downloads are the only ones still wanted
var appGridBoxArt = { serverUid: null, urls: {} }; // The URLs of the box art of the app grid by app ID, for the host of the grid: a grid of the same host built again shows them again at once (showApps())
var pairingCert; // Loads the generated certificate
var myUniqueid;
var api; // The `api` should only be set if we're in a host-specific screen, on the initial screen it should always be null
var isInGame = false; // Flag indicating whether the game has started, initial value is false
var streamLaunchId = 0; // Number of the latest stream launch, which replies of an older or cancelled launch are ignored by, initial value is 0
var streamLaunchHost = null; // Host of the latest stream launch, initial value is null
var streamLaunchAppTitle = ''; // Title of the app of the latest stream launch, which the Stream Menu shows, initial value is empty
var streamLaunchAppId = null; // ID of the app of the latest stream launch, which a retry after no video starts again, initial value is null
var streamRetried = {}; // The kinds of start once more that the latest stream launch already had (retryStreamStart()), e.g. { noVideo: true }, initial value is empty
var streamLaunchAnsweredAt = 0; // When the host accepted the launch or resume request of the latest stream launch (performance.now()), until its control stream connected or the stream ended, initial value is 0 (none)
var heldHostStartUntil = {}; // Until when each host may still hold a start of this TV that never connected (performance.now(), rememberHeldHostStart()), keyed by server UID
var streamBitrateMbps = 0; // Bitrate in Mbps of the latest stream launch, which the bitrate entry of the Stream Menu starts from, initial value is 0
var streamSurroundQuality = 'High'; // Surround audio quality of the latest stream launch ('High' or 'Efficient'), which the surround quality entry of the Stream Menu starts from
var audioOverloadWarning = false; // Flag indicating whether the message about sound that keeps the TV busy has shown in the current stream session (showAudioOverloadMessage() in messages.js), initial value is false
var pendingStreamRestart = null; // The changed settings that the stream reconnects with once it ended for the Stream Menu (restartStreamWithSettings()), { bitrateMbps, surroundQuality } with either or both, or null
var wasmSessionStarted = false; // Flag indicating whether the start request of the current stream reached the WASM module, initial value is false
var isDialogOpen = false; // Flag indicating whether the dialog is open, initial value is false
var isPairingInProgress = false; // Flag indicating whether a pairing process is in progress, initial value is false
var wasPairingCanceled = false; // Flag indicating whether the current pairing process was canceled by the user, initial value is false
var isClickPrevented = false; // Flag indicating whether a click on a host card should be prevented, for 2 seconds after one, initial value is false
// Times (performance.now(), which a change of the clock of the TV can't move) of the last click on a host card and of the
// last click on an app tile that started an app. The app list shows at once after the click on a host card, with the app
// started last selected, so its tile only ignores an OK right after it (the same press, or a double press) and another
// start within 2 seconds, instead of sharing the flag of the host cards and ignoring every OK for 2 seconds.
var lastHostClickAt = -Infinity;
var lastAppTileClickAt = -Infinity;
var resFpsWarning = false; // Message key of the video resolution and frame rate warning that has shown for the current selection (VIDEO_WARNINGS in tv_profile.js), initial value is false
var fps90Warning = false; // Flag indicating whether the 90 FPS cadence hint has been shown, initial value is false
var bitrateWarning = false; // Flag indicating whether the warning about a bitrate above the warning threshold of the TV (getBitrateWarningMbps() in tv_profile.js) has shown, initial value is false
var audioWarning = false; // Flag indicating whether the audio configuration warning message has shown, initial value is false
var codecWarning = false; // Flag indicating whether the video codec warning message has shown, initial value is false
var ethernetBitrateWarning = false; // Flag indicating whether the Ethernet bitrate warning message has shown, initial value is false
var h264Warning = false; // The message key of the H.264 warning that has shown (h264WarningKey() in tv_profile.js), or false
var autoAdjustBitrate = false; // Flag indicating whether resolution and frame rate changes apply the bitrate presets, which stops once the bitrate is picked by hand, initial value is false
var keptBitrateNotice = false; // Flag indicating whether the notice about a kept hand-picked bitrate has shown, initial value is false
var tvScreenSaverEnabled = null; // Last screensaver state requested from the TV, initial value is null (never requested)
var streamNetworkInfo = ''; // Network connection summary shown in the performance statistics while streaming, initial value is empty
var streamBuildInfo = ''; // The line of the full statistics with the app version, the audio backend and the audio setting of the latest stream launch (getStreamBuildInfo()), initial value is empty
var streamConnectionType = 'unknown'; // Network connection type of the current streaming session, initial value is unknown
var lastWifiSignalRefreshMs = 0; // Time of the last Wi-Fi signal strength refresh of the network connection summary, initial value is 0
var repeatAction = null; // Flag indicating whether the repeat action is set, initial value is null
var repeatSource = null; // Gamepad input that started the repeat action (e.g. '0 button 13' or '0 axis 1'), which alone may stop it on its release, initial value is null
var lastInvokeTime = 0; // Flag indicating the last invoke time, initial value is 0
var repeatTimeout = null; // Flag indicating whether the repeat timeout is set, initial value is null
var repeatFrame = null; // Animation frame request of the running repeat action, initial value is null
var gamepadAxisDirections = {}; // Direction (-1, 0 or 1) of each gamepad stick axis of the menus past the action threshold, keyed like repeatSource, initial value is empty
var gamepadAxisReleases = {}; // The direction that each gamepad stick axis of the menus left last and when (performance.now()), as { direction, at }, keyed like repeatSource, initial value is empty
var gamepadReverseSteps = {}; // The step of each gamepad stick axis into the direction opposite to the one it just left, which waits to see whether the stick only snapped back ({ timer, since, operation }), keyed like repeatSource, initial value is empty
var gamepadButtonTimes = {}; // When each gamepad button of the menus was pressed (a D-pad button also released) last (performance.now()), as { pressedAt, releasedAt }, keyed like repeatSource, initial value is empty
var nonStandardGamepadNotices = new Set(); // Ids of the gamepads with a non-standard layout that the notice has shown for since the app started, initial value is empty
var navigationTimeout = null; // Flag indicating whether the navigation timeout is set, initial value is null
const BUILD_TYPE = '__BUILD_TYPE__'; // Placeholder for build type, which should be replaced during the build process
const BUILD_COMMIT = '__BUILD_COMMIT__'; // Placeholder for build commit, which should be replaced during the build process
const SMART_HUB_PREVIEW_PORT = 8889; // Port of the box art server of the Smart Hub service (res/service/service.js). The regular Moonlight app uses 8888, so this build uses its own port to run next to it
const REPO_OWNER = '__REPO_OWNER__'; // Placeholder for repository owner, which should be replaced during the build process
const REPO_NAME = '__REPO_NAME__'; // Placeholder for repository name, which should be replaced during the build process
var _smartHubLocalMessagePort = null; // Local message port for receiving messages from the Smart Hub service
var _smartHubMessagePortListener = null; // Listener ID for the Smart Hub local message port
var _previewApps = {}; // Per-host app cache for Smart Hub Preview: {serverUid: {hostname, address, apps: [{id, title, imageUri}]}}
var _isSmartHubSupported = false; // Flag indicating if Smart Hub Preview is supported on this device
const SMART_HUB_SUPPORT_KEY = 'smartHubSupported2'; // Key of localStorage that keeps the answer of the Smart Hub service whether it supports the Preview tiles (probeSmartHubSupport())
const LEGACY_SMART_HUB_SUPPORT_KEY = 'smartHubSupported'; // Key of the same answer in 2.1.0 and earlier, which also stored 'false' after a single failed launch of the service, so it isn't trusted
const SMART_HUB_PROBE_TIMEOUT_MS = 5000; // Longest wait in ms for the answer of the Smart Hub service to the probe, after which this start goes on without the Preview tiles
const SMART_HUB_PREVIEW_MAX_TIZEN = 6.0; // Newest Tizen version with the Preview tiles of Smart Hub: Samsung lists the TVs of 2016 to 2021 for them, and the app installs from Tizen 5.5 (2020) on
const GAME_MODE_PLATFORM_VERSION_KEY = 'gameModePlatformVer'; // Key of the Tizen version that the game mode switch was stored on, so that a switch left on from before an update of the TV to Tizen 9.0 or newer gets its compatibility warning once
var isGameModeUpdateWarningPending = false; // Whether the stored settings ask for that warning, which waits until the hosts show (warnGameModeAfterTizenUpdate())
var isSurroundQualityNoticePending = false; // Whether the stored settings ask for the notice about the default of 'Surround audio quality' (SURROUND_QUALITY_NOTICE_KEY in tv_profile.js), which waits until the hosts show (showSurroundQualityNotice())

const REPEAT_DELAY = 350; // Repeat delay set to 350ms (milliseconds)
const REPEAT_INTERVAL = 100; // Repeat interval set to 100ms (milliseconds)
const ACTION_THRESHOLD = 0.5; // Threshold for initial navigation set to 0.5
const ACTION_RELEASE_THRESHOLD = 0.3; // A stick past the action threshold keeps its direction until it is back below this, so that it doesn't step again and again while it wobbles around the action threshold (gamepad.js reports the crossing, AXIS_RELEASE_THRESHOLD)
const STICK_REVERSE_GUARD = 200; // Time in ms after a stick left a direction in which the opposite direction only counts if the stick stays there for STICK_SNAP_BACK: a stick that is let go snaps back past its centre for a moment
const STICK_SNAP_BACK = 60; // Longest time in ms that a stick which is let go stays past its centre on the other side (30 to 40 ms measured); a quick correction into the opposite direction stays there longer
const NAVIGATION_DELAY = 150; // Delay in ms of a move of the left stick in the menus, so that a diagonal stick movement doesn't make two steps
const BUTTON_NAVIGATION_DELAY = 50; // Delay in ms of A, B, Select and Start of a gamepad in the menus, close to the keys of the remote, which act at once
const BUTTON_REPEAT_GUARD = 150; // Time in ms after a press of A, B, Select or Start of a gamepad in which another press of the same button doesn't count: one press that the controller or the TV reports twice
const DPAD_BOUNCE_GUARD = 40; // Longest release of a D-pad button in ms that counts as a bounce of the same press, two polls of the menus (MENU_POLL_INTERVAL_MS in gamepad.js); a new press comes at least three polls after the release
const UPDATE_TIMESTAMP = 'lastUpdateCheck'; // Use the update check timestamp key to determine the last update check
const UPDATE_VERSION = 'latestUpdateVersion'; // // Use the update version key to cache the latest version found
const UPDATE_NOTICE_VERSION = 'updateNoticeVersion'; // Key of the newer version that the update notice was shown for, so that it shows once per version
const UPDATE_INTERVAL = 24 * 60 * 60 * 1000; // Automatic check for updates interval is set to 24 hours
const CODEC_MODES_REFRESH_TIMEOUT_MS = 1500; // Longest wait in ms for the codec modes of the host after a launch or resume request
const THREAD_POOL_SIZE = 20; // Threads of the module that are loaded before a stream starts (fillThreadPool()). It needs up to 17 of them, one of which sends the requests to the hosts
const THREAD_POOL_PARALLEL_LOADS = 3; // How many threads load at the same time while the hosts show, so that a TV with four processor cores keeps one for the menu
const THREAD_POOL_WAIT_TIMEOUT_MS = 5000; // Longest wait in ms of a stream start for the threads (waitForThreadPool()), about half the time that the host holds the start for the TV
const THREAD_POOL_LOGGED_WAIT_MS = 50; // A shorter wait for the threads isn't logged
const SCAN_ABORT_PAUSE_MS = 300; // Pause in ms before the request of an app list right after it stopped a scan of the network, whose requests the TV is still dropping
// The surroundAudioInfo of the launch and resume requests for each audio configuration: the channel mask << 16 | the
// channel count, as MAKE_AUDIO_CONFIGURATION() of moonlight-common-c builds them (Limelight.h) and moonlight-qt sends
// them. Sunshine hands it to the prep commands of an app (SUNSHINE_CLIENT_AUDIO_CONFIGURATION).
const SURROUND_AUDIO_INFO = Object.freeze({ 'Stereo': 0x030002, '51Surround': 0x3F0006, '71Surround': 0x63F0008 });

// The surroundAudioInfo of the launch and resume requests for an audio configuration of the settings, stereo for an
// unknown one, which the module streams in stereo as well (wasm/main.cpp)
function getSurroundAudioInfo(audioConfig) {
  return Object.prototype.hasOwnProperty.call(SURROUND_AUDIO_INFO, audioConfig) ? SURROUND_AUDIO_INFO[audioConfig] : SURROUND_AUDIO_INFO.Stereo;
}

// The audio configuration that a stream asks the host for, from the audio configuration of the settings and the audio
// backend: with the Web Audio backend always stereo. That backend hands the decoded channels to an output of the
// browser that stays at two channels (wasm/platform/audio.js), where the Web Audio rules play only front left and
// right of a 7.1 stream, since eight channels have no down-mix, and mix 5.1 down without the LFE and without headroom,
// which clips. Asked for stereo, the PC mixes its sound down itself, and the TV decodes 2 instead of 6 or 8 channels.
// The audio configuration of the settings stays as it is, so that the media player of the TV plays surround again.
function getStreamAudioConfig(audioConfig, audioBackend) {
  return audioBackend === 'WebAudio' ? 'Stereo' : audioConfig;
}

// The line of the full statistics that names the app and the sound of a stream, so that a photo of the overlay tells
// which build and which audio path ran, e.g. 'Moonlight Plus 2.3.1 · TV media player (EMSS) · 5.1 Efficient': the name
// and version of the app, the audio backend as the settings name it, and the audio configuration that the stream asks
// the host for (getStreamAudioConfig(): stereo with Web Audio, whatever the setting) with the surround audio quality,
// which only 5.1 and 7.1 have. What the host then sends is on the 'Audio stream' line of the statistics. With the audio
// output disabled, the line ends with that. The module plays an audio backend that it doesn't know with the media
// player of the TV, and an audio configuration that it doesn't know in stereo (wasm/main.cpp).
function getStreamBuildInfo(appName, audioBackend, audioConfig, surroundQuality) {
  const parts = [appName];
  if (audioBackend === 'Disabled') {
    parts.push(t('No audio output'));
  } else {
    parts.push(audioBackend === 'WebAudio' ? t('Browser (Web Audio)') : t('TV media player (EMSS)'));
    const channels = audioConfig === '51Surround' ? '5.1' : (audioConfig === '71Surround' ? '7.1' : '');
    parts.push(channels ? channels + ' ' + (surroundQuality === 'Efficient' ? t('Efficient') : t('High')) : t('Stereo'));
  }
  return parts.join(' \u00b7 ');
}

// The resolutions whose game settings GeForce Experience knows for 'Optimize game settings', as moonlight-android
// (NvHTTP.java) lists them
const GFE_GAME_OPTIMIZATION_RESOLUTIONS = Object.freeze(['1280x720', '1920x1080', '3840x2160']);

// The sops value of the launch and resume requests (1 or 0) for the setting 'Optimize game settings', the host and the
// resolution and frame rate of the stream. Sunshine and the hosts based on it only use it themselves to switch the
// display of the host to the stream (display device configuration) and do nothing with it while that is off, but they
// pass it to the commands of the app they start as SUNSHINE_CLIENT_ENABLE_SOPS (Apollo also as
// APOLLO_CLIENT_ENABLE_SOPS). GeForce Experience rewrites the settings of the game instead, and sets them to 720p at
// 60 FPS when it doesn't know the resolution or gets more than 60 FPS, which stays in the game after the stream. So,
// combining the checks of moonlight-qt (a listed display mode, session.cpp) and moonlight-android (720p, 1080p or 4K,
// NvHTTP.java), the app asks GeForce Experience for it only at 720p, 1080p or 4K, and only at a resolution among the
// display modes that the host lists, when it lists any. Above 60 FPS, where those clients send a frame rate of 0, the
// app turns it off.
function getGameOptimizationsRequest(host, width, height, frameRate, enabled) {
  if (!enabled) {
    return 0;
  }
  if (!host || !host.isNvidiaServerSoftware) {
    return 1;
  }
  const streamWidth = parseInt(width, 10);
  const streamHeight = parseInt(height, 10);
  const displayModes = host.supportedDisplayModes || {};
  const knownResolution = GFE_GAME_OPTIMIZATION_RESOLUTIONS.indexOf(streamWidth + 'x' + streamHeight) >= 0;
  // The display modes of the host are keyed by height and width (NvHTTP in utils.js)
  const listedMode = Object.keys(displayModes).length === 0 ||
    Object.prototype.hasOwnProperty.call(displayModes, streamHeight + ':' + streamWidth);
  return knownResolution && listedMode && parseInt(frameRate, 10) <= 60 ? 1 : 0;
}

// Called by the common.js module
function attachListeners() {
  changeUiModeForWasmLoad();

  // Register loadSystemInfo to run when language is initialized, and every time it changes, and add the [Unsupported]
  // label to the resolution menu and the note to the video codec menu again after each translation pass rewrote them
  if (window.i18n && typeof window.i18n.onRefresh === 'function') {
    window.i18n.onRefresh(loadSystemInfo);
    window.i18n.onRefresh(labelUnsupportedResolutions);
    window.i18n.onRefresh(labelVideoCodecSupport);
  } else {
    // Fallback if i18n is not present
    loadSystemInfo();
  }

  const i18nInitPromise = (window.i18n && typeof window.i18n.init === 'function')
    ? window.i18n.init().catch((error) => {
      console.warn('%c[index.js, attachListeners]', 'color: green;', 'Warning: i18n initialization failed: ' + error);
    })
    : Promise.resolve();

  i18nInitPromise.finally(() => {
    if (window.i18n && typeof window.i18n.populateLanguageMenu === 'function') {
      window.i18n.populateLanguageMenu(saveLanguagePreference);
    }
  });

  initIpAddressFields();
  filterUnsupportedResolutions();
  labelVideoCodecSupport();

  $('#addHostContainer').on('click', addHostDialog);
  $('#optimalSettingsBtn').on('click', optimalSettingsDialog);
  $('#rescanNetworkBtn').on('click', rescanNetwork);
  $('#settingsBtn').on('click', showSettings);
  $('#supportBtn').on('click', appSupportDialog);
  $('#goBackBtn').on('click', showHosts);
  $('#restoreDefaultsBtn').on('click', restoreDefaultsDialog);
  $('#quitRunningAppBtn').on('click', quitAppDialog);
  $('.videoResolutionMenu li:not(.unsupported-resolution)').on('click', saveResolution);
  $('.videoFramerateMenu li').on('click', saveFramerate);
  $('#bitrateSlider').on('input', function() {
    // A bitrate picked by hand is kept when the resolution or frame rate changes
    setAutoAdjustBitrate(false);
    saveBitrate();
  });
  $('#framePacingSwitch').on('click', saveFramePacing);
  $('#ipAddressFieldModeSwitch').on('click', saveIpAddressFieldMode);
  $('#ipAddressTextInput').on('input', updateIpAddressInputValidationState);
  $('.sortAppsListMenu li').on('click', chooseAppSortOrder);
  $('#optimizeGamesSwitch').on('click', saveOptimizeGames);
  $('#removeAllHostsBtn').on('click', deleteAllHostsDialog);
  $('#rumbleFeedbackSwitch').on('click', saveRumbleFeedback);
  $('#mouseEmulationSwitch').on('click', saveMouseEmulation);
  $('#buttonMappingBtn').on('click', ButtonMappingMenu.open);
  $('#inputTestBtn').on('click', InputTest.open);
  $('#buttonMappingCalibrate').on('click', ButtonMappingMenu.startCalibration);
  $('#buttonMappingReset').on('click', ButtonMappingMenu.reset);
  $('#buttonMappingClose').on('click', ButtonMappingMenu.close);
  $('#buttonMappingSelect, .mapping-row').on('click', function() {
    ButtonMappingMenu.step(this, 1);
  });
  $('#buttonCalibrationContinue').on('click', ButtonMappingMenu.continueCalibration);
  $('#buttonCalibrationCancel').on('click', ButtonMappingMenu.cancelCalibration);
  $('.controllerTypeMenu li').on('click', saveControllerType);
  $('.audioBackendMenu li').on('click', saveAudioBackend);
  $('.audioConfigMenu li').on('click', saveAudioConfiguration);
  $('.surroundQualityMenu li').on('click', saveSurroundQuality);
  $('#audioSyncSwitch').on('click', saveAudioSync);
  $('#audioClockSyncSwitch').on('click', saveAudioClockSync);
  $('#jitterSlider').on('input', saveAudioJitter);
  $('#playHostAudioSwitch').on('click', savePlayHostAudio);
  $('#audioQosSwitch').on('click', saveAudioQos);
  $('#videoQosSwitch').on('click', saveVideoQos);
  $('#decryptHostAudioSwitch').on('click', saveDecryptHostAudio);
  $('.videoCodecMenu li').on('click', saveVideoCodec);
  $('#hdrModeSwitch').on('click', saveHdrMode);
  $('#fullRangeSwitch').on('click', saveFullRange);
  $('#gameModeSwitch').on('click', saveGameMode);
  $('#refFrameInvalidationSwitch').on('click', saveRefFrameInvalidation);
  $('#hdrMetadataSwitch').on('click', saveHdrMetadata);
  $('#unlockAllFpsSwitch').on('click', saveUnlockAllFps);
  $('#disableWarningsSwitch').on('click', saveDisableWarnings);
  $('.performanceStatsMenu li').on('click', choosePerformanceStatsLevel);
  $('.statsPositionMenu li').on('click', chooseStatsPosition);
  $('#diagnosticLogBtn').on('click', showDiagnosticLog);
  $('#closeDiagnosticLog').on('click', closeDiagnosticLog);
  $('#navigationGuideBtn').on('click', navigationGuideDialog);
  $('#checkUpdatesBtn').on('click', checkForAppUpdates);
  $('#restartAppBtn').on('click', restartAppDialog);
  attachOverlayMenuListeners();

  const registerMenu = (elementId, view) => {
    $(`#${elementId}`).on('click', () => {
      if (view.isActive()) {
        Navigation.pop();
      } else {
        // The drop-down opens on the option that is set, and ignores an OK right after it opened (navigation.js)
        selectDropdownValue(elementId, view);
        Navigation.guardAccept(view);
        Navigation.push(view);
        // Once the menu has its place and size (the click handler of the MDL menu sets them)
        setTimeout(() => keepDropdownOnScreen(elementId), 0);
      }
    });
  }

  registerMenu('selectResolution', Views.SelectResolutionMenu);
  registerMenu('selectFramerate', Views.SelectFramerateMenu);
  registerMenu('selectBitrate', Views.SelectBitrateMenu);
  registerMenu('selectLanguage', Views.SelectLanguageMenu);
  registerMenu('selectControllerType', Views.SelectControllerTypeMenu);
  registerMenu('selectAudioBackend', Views.SelectAudioBackendMenu);
  registerMenu('selectAudio', Views.SelectAudioMenu);
  registerMenu('selectSurroundQuality', Views.SelectSurroundQualityMenu);
  registerMenu('selectAudioJitter', Views.SelectAudioJitterMenu);
  registerMenu('selectCodec', Views.SelectCodecMenu);
  registerMenu('selectPerformanceStats', Views.SelectPerformanceStatsMenu);
  registerMenu('selectStatsPosition', Views.SelectStatsPositionMenu);
  registerMenu('selectSortAppsList', Views.SelectSortAppsListMenu);

  $(window).resize(fullscreenWasmModule);

  Controller.startWatching();
  window.addEventListener('gamepadinputchanged', handleGamepadMenuInput);
}

// Select the option of a drop-down of the settings that is set, i.e. the one with the data-value of the button of its
// row (rowId), so that the drop-down opens on it instead of on its first option or the one that was highlighted the
// last time: a second OK then chooses what is set already, instead of e.g. 480p, 30 FPS or H.264. The drop-downs of the
// two sliders (bitrate and audio jitter) have no options, and a value that no option has keeps the selection.
function selectDropdownValue(rowId, view) {
  const value = document.getElementById(rowId).getAttribute('data-value');
  if (value === null) {
    return;
  }
  const options = view.view.func();
  for (let i = 0; i < options.length; i++) {
    if (options[i].getAttribute && options[i].getAttribute('data-value') === value) {
      view.view.index = i;
      return;
    }
  }
}

// Scroll the settings pane so far that the drop-down of a row (rowId, the id of its button) shows completely: the
// drop-downs of the last rows of a section (Controller type sent to the PC, Statistics position) opened beyond the bottom
// of the screen, where two of their four options couldn't be seen. The stylesheet gives the drop-down a bottom padding,
// which keeps that distance to the edge of the screen.
function keepDropdownOnScreen(rowId) {
  const button = document.getElementById(rowId);
  const row = button ? button.closest('.setting-option') : null;
  const container = row ? row.querySelector('.mdl-menu__container') : null;
  const pane = document.getElementById('settings-right-pane');
  if (!container || !pane) {
    return;
  }
  const overflow = container.getBoundingClientRect().bottom - Math.min(pane.getBoundingClientRect().bottom, window.innerHeight);
  if (overflow > 0) {
    pane.scrollTop += Math.ceil(overflow);
  }
}

// Map the gamepad input of the menus, which gamepad.js reports as 'gamepadinputchanged' events, to Navigation operations
// (W3C standard layout, see wasm/gamepad.cpp). A accepts, B goes back, Select presses and Start switches like CH+ and
// CH- of the remote, each after the short delay of the buttons. The D-pad moves right away and the left stick past the
// action threshold after the longer navigation delay, and both repeat while held. A release, or a stick back below the
// release threshold, only stops the repeat that the same input started, so a jittering resting stick or another released
// button no longer cancels a held D-pad. An action button still ends a repeat, since its operation runs on the focused item.
//
// One press must count once, whatever the controller or the TV reports for it, without a delay for the press itself:
// - A, B, Select and Start ignore another press of the same button of the same gamepad within BUTTON_REPEAT_GUARD of
//   the press that counted. A second press within the delay of the buttons used to push the operation back instead.
// - A D-pad button that is released for at most DPAD_BOUNCE_GUARD and pressed again is the same press: it doesn't step
//   again, and its repeat goes on as if it had never been released. Two deliberate presses, also 150 ms apart, are
//   released for longer and both step, also when the page was busy while the button was released: gamepad.js tells by
//   how much a read of the gamepads came late (lateBy), and the release counts from when that read was due.
// - A stick direction holds until the stick is back below ACTION_RELEASE_THRESHOLD, and within STICK_REVERSE_GUARD of
//   leaving a direction the opposite one only steps if the stick stays there for more than STICK_SNAP_BACK
//   (stepStickBack()): a stick that is let go snaps back past its centre and used to step back, e.g. from the surround
//   quality or the bitrate that was just chosen in the Stream Menu. A quick correction to the other side lasts longer
//   and steps when the stick leaves it, or after the delay of the stick if it stays.
function handleGamepadMenuInput(e) {
  const gamepadIndex = e.detail.gamepad;
  const now = performance.now();
  // The launch screen of a stream (showStreamMode()): B cancels the start like RETURN and RED, once per press, and the
  // other buttons and the sticks do nothing, since the menus are stopped there
  if (isInGame === true && !isStreamConnected) {
    handleLaunchScreenGamepadInput(gamepadIndex, e.detail.changes, now);
    return;
  }
  // Iterate through each change in the gamepad input
  e.detail.changes.forEach((change) => {
    const { type, index, pressed, value } = change;
    const source = gamepadIndex + ' ' + type + ' ' + index;
    if (type === 'button') {
      // Handle button mapping
      const buttonMapping = {
        0: () => Navigation.accept(),
        1: () => Navigation.back(),
        8: () => Navigation.press(),
        9: () => Navigation.switch(),
      };
      // Handle D-Pad mapping
      const dPadMapping = {
        12: () => Navigation.up(),
        13: () => Navigation.down(),
        14: () => Navigation.left(),
        15: () => Navigation.right(),
      };
      const times = gamepadButtonTimes[source] || (gamepadButtonTimes[source] = { pressedAt: -Infinity, releasedAt: -Infinity });
      // Handle button press
      if (pressed) {
        if (buttonMapping[index]) {
          // The same press reported again changes nothing: the operation of the first report stays on its way
          if (now - times.pressedAt < BUTTON_REPEAT_GUARD) {
            return;
          }
          times.pressedAt = now;
          delayedNavigation(buttonMapping[index], BUTTON_NAVIGATION_DELAY);
          // Clear repeat action and timeout for non-navigation buttons
          stopRepeatAction();
        } else if (dPadMapping[index]) {
          if (now - times.releasedAt < DPAD_BOUNCE_GUARD) {
            // The press that bounced goes on: no step, and its repeat starts when it would have without the bounce
            startRepeatAction(dPadMapping[index], source, Math.max(0, REPEAT_DELAY - (now - times.pressedAt)));
            return;
          }
          times.pressedAt = now;
          dPadMapping[index]();
          // Set repeat action and timeout to the mapped D-Pad button
          startRepeatAction(dPadMapping[index], source);
        }
      } else {
        // A read of the gamepads that came late (the page was busy, e.g. with drawing the step of this press) saw the
        // release late: it counts from when that read was due, so that a press right after it is not taken for a bounce
        times.releasedAt = now - (e.detail.lateBy || 0);
        if (repeatSource === source) {
          // Clear repeat action and timeout if the button that started it is released
          stopRepeatAction();
        }
      }
    } else if (type === 'axis') {
      // Handle axis mapping: the operations for the negative and the positive direction
      const axisMapping = {
        0: [() => Navigation.left(), () => Navigation.right()],
        1: [() => Navigation.up(), () => Navigation.down()],
      };
      if (!axisMapping[index]) {
        return;
      }
      const previous = gamepadAxisDirections[source] || 0;
      // A direction holds until the stick is back below the release threshold; a new one starts past the action threshold
      const direction = previous !== 0 && value * previous > ACTION_RELEASE_THRESHOLD ? previous :
        (value < -ACTION_THRESHOLD ? -1 : (value > ACTION_THRESHOLD ? 1 : 0));
      // A stick that stays on the same side of the threshold only moved a little, or jitters, so it changes nothing
      if (direction === previous) {
        return;
      }
      gamepadAxisDirections[source] = direction;
      if (previous !== 0) {
        const reverseStep = gamepadReverseSteps[source];
        if (reverseStep !== undefined) {
          clearTimeout(reverseStep.timer);
          delete gamepadReverseSteps[source];
          // A read that came late (the page was busy) saw the stick leave late: it counts from when that read was due
          if (now - (e.detail.lateBy || 0) - reverseStep.since > STICK_SNAP_BACK) {
            // A quick correction into the opposite direction: its step comes now
            reverseStep.operation();
            gamepadAxisReleases[source] = { direction: previous, at: now };
          }
          // Otherwise the stick only snapped back past its centre: its step is dropped, and the direction that it left
          // before stays the one it left last
        } else {
          gamepadAxisReleases[source] = { direction: previous, at: now };
        }
        if (repeatSource === source) {
          // Clear repeat action and timeout if the axis that started it is released
          stopRepeatAction();
        }
      }
      if (direction !== 0) {
        const operation = axisMapping[index][direction < 0 ? 0 : 1];
        const released = gamepadAxisReleases[source];
        if (released && released.direction === -direction && now - released.at < STICK_REVERSE_GUARD) {
          stepStickBack(operation, source, now);
          return;
        }
        delayedNavigation(operation, NAVIGATION_DELAY);
        // Set repeat action and timeout to the mapped axis
        startRepeatAction(operation, source);
      }
    }
  });
}

// B on the launch screen of a stream cancels its start (endStartingOrRunningStream() in remote_controller.js), with the
// guard of the buttons of the menus against a press that a controller reports twice (BUTTON_REPEAT_GUARD)
function handleLaunchScreenGamepadInput(gamepadIndex, changes, now) {
  changes.forEach((change) => {
    if (change.type !== 'button' || change.index !== 1 || !change.pressed) {
      return;
    }
    const source = gamepadIndex + ' button 1';
    const times = gamepadButtonTimes[source] || (gamepadButtonTimes[source] = { pressedAt: -Infinity, releasedAt: -Infinity });
    if (now - times.pressedAt < BUTTON_REPEAT_GUARD) {
      return;
    }
    times.pressedAt = now;
    console.log('%c[index.js, handleLaunchScreenGamepadInput]', 'color: green;', 'B of gamepad ' + gamepadIndex + ' cancels the start of the stream.');
    endStartingOrRunningStream();
  });
}

// Step into the direction opposite to the one that a stick just left (at `since`, from performance.now()) after the delay
// of the stick if it stays there, or when it leaves it after more than STICK_SNAP_BACK (handleGamepadMenuInput(), which
// drops the step of a shorter stay). The step has a timer of its own, so that it doesn't replace the step of the
// direction before it that is still on its way, which a short flick of the stick leaves behind. Its repeat starts as
// long after the step as that of any other stick move.
function stepStickBack(operation, source, since) {
  if (gamepadReverseSteps[source] !== undefined) {
    clearTimeout(gamepadReverseSteps[source].timer);
  }
  const timer = setTimeout(() => {
    delete gamepadReverseSteps[source];
    operation();
    startRepeatAction(operation, source, REPEAT_DELAY - NAVIGATION_DELAY);
  }, NAVIGATION_DELAY);
  gamepadReverseSteps[source] = { timer, since, operation };
}

// Start repeating a navigation operation of a held gamepad input after the repeat delay, or after the given delay in ms,
// replacing the repeat that runs
function startRepeatAction(operation, source, delay) {
  stopRepeatAction();
  repeatAction = operation;
  repeatSource = source;
  lastInvokeTime = Date.now();
  repeatTimeout = setTimeout(() => {
    repeatFrame = requestAnimationFrame(repeatActionHandler);
  }, delay === undefined ? REPEAT_DELAY : delay);
}

// Drop the gamepad navigation that is on its way: the operation of a button or stick that waits for the navigation delay
// and the repeat of a held one, e.g. of a stick that was moved for the calibration of the sticks (button_mapping.js)
function cancelGamepadNavigation() {
  clearTimeout(navigationTimeout);
  cancelStickStepsBack();
  stopRepeatAction();
}

// Drop the steps of the sticks that wait for the stick to stay in the direction opposite to the one it left (stepStickBack())
function cancelStickStepsBack() {
  Object.keys(gamepadReverseSteps).forEach((source) => clearTimeout(gamepadReverseSteps[source].timer));
  gamepadReverseSteps = {};
}

// Forget what the sticks of the gamepads did in the menus, and stop what a held D-pad or stick still does there: for a
// start or stop of the polling of the gamepads (a stream starts, the Stream Menu opens or closes), after which the
// release of a held input can no longer be detected and the menus take a fresh snapshot of the gamepads. Without it a
// step or a repeat of a stick could run on after the menus closed.
function resetGamepadMenuInput() {
  stopRepeatAction();
  cancelStickStepsBack();
  gamepadAxisDirections = {};
  gamepadAxisReleases = {};
}

// Stop the repeat action, its pending start and its animation frame loop
function stopRepeatAction() {
  repeatAction = null;
  repeatSource = null;
  clearTimeout(repeatTimeout);
  cancelAnimationFrame(repeatFrame);
}

function changeUiModeForWasmLoad() {
  if (typeof setUiView === 'function') {
    setUiView('loading');
  }
  $('#main-header').hide();
  $('#main-header').children().hide();
  $('#main-content').children().not('#listener, #wasmSpinner').hide();
  $('#wasmSpinner').css('display', 'inline-block');
  $('#wasmSpinnerLogo').show();
  $('#wasmSpinnerMessage').text(t('Loading Moonlight...'));
}

function moduleDidLoad() {
  // Log once what the TV supports of WebAssembly, now that the runtime of the module has set up its sockets
  // (tv_profile.js)
  logWebAssemblyFeatures();
  loadHTTPCerts();
}

// Check if the application is running in a forced Game Mode variant based on Tizen AppMetaData
function checkForceGMVariant() {
  try {
    var metaData = tizen.application.getAppMetaData(appInfo.id);
    // Check if the AppMetaData contains the key-value pair indicating forced Game Mode
    if (metaData && metaData.some(m => m.key === 'http://samsung.com/tv/metadata/use.game.mode' && m.value === 'true')) {
      return true;
    }
  } catch (error) {
    console.warn('%c[index.js, checkForceGMVariant]', 'color: green;', 'Failed to probe AppMetaData for ForceGM check: ', error);
  }
  // Return false if the application is not running in a forced Game Mode variant
  return false;
}

// Formats the build version string based on the build type and commit information
function getBuildVersion(version) {
  // Append pre-release identifier and short commit SHA to the version number for development builds
  if (BUILD_TYPE === 'development' && BUILD_COMMIT) {
    return `${version} (pre-${BUILD_COMMIT})`;
  }
  // Return only the version number without any additional metadata for release builds
  return version;
}

// Handles repeated execution of the current action based on a specified interval
function repeatActionHandler() {
  // Check if repeat action is set and enough time has passed since the last invocation
  if (repeatAction && Date.now() - lastInvokeTime > REPEAT_INTERVAL) {
    repeatAction();
    // Update the last invocation time
    lastInvokeTime = Date.now();
  }
  // Check if repeat action is still set, then schedule the next execution frame
  if (repeatAction) {
    repeatFrame = requestAnimationFrame(repeatActionHandler);
  }
}

// Run a navigation operation of a gamepad after the given delay in ms, replacing the one that still waits
function delayedNavigation(callback, delay) {
  // Clear any existing navigation timeout
  clearTimeout(navigationTimeout);
  // Set a new navigation timeout with the provided callback and delay
  navigationTimeout = setTimeout(callback, delay);
}

// Updates the host status indicator based on the host's online and paired status
function updateHostStatusIndicator(host) {
  // Find the desired host cell using the server UUID (by its ID, never as a selector that the UUID is a part of)
  var hostCell = document.getElementById('host-' + host.serverUid);
  var indicator = document.getElementById('host-status-' + host.serverUid);

  // Update the host cell inactive styling class
  if (hostCell) {
    // Check if the host is currently online
    if (host.online) {
      // If the host is online, show it as active
      hostCell.classList.remove('host-cell-inactive');
    } else {
      // If the host is offline, show it as inactive
      hostCell.classList.add('host-cell-inactive');
    }
  }

  // Show the state on the card and in the hero area (launcher.js)
  if (typeof Launcher !== 'undefined') {
    Launcher.renderHostStatus(host);
  }

  // If the indicator element is not found, exit the function early
  if (!indicator) {
    return;
  }
  // Set the appropriate status badge based on the host status, which the stylesheet draws from data-status
  if (host.online === undefined || host.online === null) {
    indicator.style.display = 'none';
    indicator.setAttribute('data-status', '');
  } else if (!host.online) {
    indicator.style.display = 'block';
    indicator.setAttribute('data-status', 'offline');
  } else if (host.online && !host.paired) {
    indicator.style.display = 'block';
    indicator.setAttribute('data-status', 'locked');
  } else {
    indicator.style.display = 'none';
    indicator.setAttribute('data-status', '');
  }
}

// The Wake PC dialog that waits for its host to come online (autoWolDialog()), as { host, onOnline }, or null
var wolDialogWait = null;

// Show what the background polling found out about a host, and close the Wake PC dialog that waits for it once it's
// online, since the poll of the dialog itself can wait behind a scan of the network or a slow request
function onBackgroundPollResult(host) {
  updateHostStatusIndicator(host);
  if (host.online === true && wolDialogWait && wolDialogWait.host.serverUid === host.serverUid) {
    wolDialogWait.onOnline();
  }
}

function beginBackgroundPollingOfHost(host) {
  // Clear any existing polling interval for this host before starting a new one.
  // Without this, every call to beginBackgroundPollingOfHost (e.g. on each navigation
  // back to the host view) would leak the old setInterval, causing multiple overlapping
  // poll loops that corrupt the _pollCompletionCallbacks deduplication guard and
  // prevent the host from ever recovering to the online state.
  endBackgroundPollingOfHost(host);
  // Number this start, so that only its poll loop runs. A start that comes while the first refresh of an earlier one is
  // still running (e.g. Rescan network during the scan at startup, which both resume the polling once the scan ends,
  // or a return to the hosts right after opening one) would otherwise let that refresh start a second loop as well,
  // since it finds the entry of the new start in activePolls: the host would get two requests every 5 seconds, and the
  // timer of one loop could no longer be cleared.
  var generation = (pollGenerations[host.serverUid] || 0) + 1;
  pollGenerations[host.serverUid] = generation;
  var isCurrentPoll = function() {
    return activePolls.hasOwnProperty(host.serverUid) && pollGenerations[host.serverUid] === generation;
  };
  // Ensure the key exists so the check in scheduleNextPoll passes
  activePolls[host.serverUid] = null;

  // Refresh server info before attempting to start background polling of the host. This request sets whether the host is
  // online in any case, so a host that is unknown since the start (online null, loadHTTPCertsCb()) is known once it ends,
  // within the timeouts of the request (_openUrlWithTimeout() in utils.js); hostChosen() and the deep links wait for it.
  var statusCheck = host.refreshServerInfo().then(function(ret) {
    console.log('%c[index.js, beginBackgroundPollingOfHost]', 'color: green;', 'Starting background polling of host ' + host.serverUid, host, '\n' + host.toString()); // Logging both object (for console) and toString-ed object (for text logs)
    
    // The fast-path ping succeeded! Mark the host online instantly to prevent the UI from
    // flashing offline in the .finally block, and to skip the redundant 0-delay poll.
    host.online = true;
    host.pinnedKeyMismatch = false;
  }).catch(function(failedRefreshInfo) {
    // The PC answered with its pinned key that it no longer accepts this TV (HOST_REFUSED_TV_ERROR of utils.js): it is
    // online and not paired, so its card shows Unpaired and OK pairs it again, as after pollServer(). Its app list is
    // of no use until then.
    if (failedRefreshInfo === HOST_REFUSED_TV_ERROR) {
      console.warn('%c[index.js, beginBackgroundPollingOfHost]', 'color: green;', 'Warning: ' + host.hostname + ' no longer accepts this TV.');
      host.markRefusedByHost();
      host.online = true;
      host.pinnedKeyMismatch = false;
      host._memCachedApplist = null;
      return;
    }
    console.error('%c[index.js, beginBackgroundPollingOfHost]', 'color: green;', 'Error: Failed to refresh server info! Returned error was: ' + failedRefreshInfo + '! Failed server was: ' + '\n', host, '\n' + host.toString()); // Logging both object (for console) and toString-ed object (for text logs)

    // Set host to offline and clear the app list cache
    host.online = false;
    host._memCachedApplist = null;
    // A device answered at the address of the PC with another key than the pinned one: only the message differs
    host.pinnedKeyMismatch = isPinnedKeyMismatchError(failedRefreshInfo);
  }).finally(function() {
    // Update the UI after the network finishes
    onBackgroundPollResult(host);

    // A later start took over the polling of the host, whose loop may be polling already, so leave its state alone
    if (pollGenerations[host.serverUid] !== generation) return;

    // Reset the failure count so that the polls below start with a clean slate.
    // Note: resetting _consecutivePollFailures to 0 here is always safe. If the
    // host was previously online, this counter was already 0 (it is reset to 0 on
    // every successful poll). Online *recovery* (host.online = true) is set
    // unconditionally in pollServer's success callback regardless of this counter;
    // the counter only gates the *offline* direction (host.online = false after
    // >= 2 consecutive failures inside pollServer), so resetting it here does not
    // interfere with future offline detection either.
    // The callbacks of a poll that is still running stay: pollServer() calls each of them once it ends, also when one
    // of them throws, so none can block the next poll. Emptying the list here threw away the callback of the Wake PC
    // dialog when its poll ran while the scan at startup ended, which left the dialog open after the PC woke up.
    host._consecutivePollFailures = 0;

    var scheduleNextPoll = function(delay) {
      // Stop if the poll was canceled (ID removed from activePolls) or a later start took over
      if (!isCurrentPoll()) return;

      activePolls[host.serverUid] = window.setTimeout(function() {
        // In case it was canceled while waiting
        if (!isCurrentPoll()) return;

        host.pollServer(function(returnedHost) {
          // Update the UI after the network finishes
          onBackgroundPollResult(returnedHost);

          // In case it was canceled while the network request was running
          if (!isCurrentPoll()) return;

          // Schedule the next poll for 5 seconds AFTER this one finished
          scheduleNextPoll(5000);
        });
      }, delay);
    };

    // Check if the host is currently online
    if (host.online) {
      // The host was already online, so start polling in the background now
      scheduleNextPoll(5000);
    } else {
      // The host was offline, so poll immediately to check the host's status
      scheduleNextPoll(0);
    }
  });
  hostStatusChecks[host.serverUid] = statusCheck;
  return statusCheck;
}

// Resolves once the host answered or failed to answer, i.e. host.online is true or false. A stored host is unknown (null)
// from the start of the app until the first request of its polling ends (beginBackgroundPollingOfHost()), which starts
// with the start of the app; a host whose polling never started gets it now.
function whenHostStatusKnown(host) {
  if (host.online === true || host.online === false) {
    return Promise.resolve();
  }
  var statusCheck = hostStatusChecks[host.serverUid] || beginBackgroundPollingOfHost(host);
  return statusCheck.then(function() {}, function() {});
}

function startPollingHosts() {
  var pollPromises = [];
  for (var hostUID in hosts) {
    pollPromises.push(beginBackgroundPollingOfHost(hosts[hostUID]));
  }
  return Promise.all(pollPromises);
}

function endBackgroundPollingOfHost(host) {
  console.log('%c[index.js, endBackgroundPollingOfHost]', 'color: green;', 'Stopping background polling of host ' + host.serverUid, host, '\n' + host.toString()); // Logging both object (for console) and toString-ed object (for text logs)
  // Clear the host's polling interval and remove it from the activePolls object, also while the first
  // refresh is still running and the entry is null, otherwise the polling would start anyway when it finishes
  if (activePolls.hasOwnProperty(host.serverUid)) {
    window.clearTimeout(activePolls[host.serverUid]);
    delete activePolls[host.serverUid];
  }
}

function stopPollingHosts() {
  for (var hostUID in hosts) {
    endBackgroundPollingOfHost(hosts[hostUID]);
  }
}

// Whether a scan of the local network that the Rescan network button started is running
var isNetworkRescanRunning = false;

// Scan the local network for hosts again (the subnet scan of static/js/mdns-browser/main.js, which stands in for mDNS
// discovery on Tizen), e.g. for a PC that came online after the app started or got a new IP address. As at startup, the
// background polling of the known hosts pauses while the scan runs, since both together can exhaust the network stack
// of the TV, and resumes afterwards while the hosts are shown. Returns a promise that resolves once the scan is done.
function rescanNetwork() {
  if (isNetworkRescanRunning) {
    snackbarLog('The local network is already being scanned.');
    return Promise.resolve();
  }
  if (isInGame || typeof startSubnetScanner !== 'function') {
    return Promise.resolve();
  }
  isNetworkRescanRunning = true;
  console.log('%c[index.js, rescanNetwork]', 'color: green;', 'Rescanning the local network for hosts...');
  $('#rescanNetworkBtn').addClass('is-scanning');
  snackbarLog('Scanning the local network for new PCs...');
  stopPollingHosts();
  return Promise.resolve().then(function() {
    return startSubnetScanner();
  }).catch(function(error) {
    console.warn('%c[index.js, rescanNetwork]', 'color: green;', 'Warning: The scan of the local network failed: ', error);
  }).then(function() {
    isNetworkRescanRunning = false;
    isSubnetScanFinished = true;
    $('#rescanNetworkBtn').removeClass('is-scanning');
    console.log('%c[index.js, rescanNetwork]', 'color: green;', 'Finished rescanning the local network.');
    // The polling of the hosts runs only while they are shown; opening a host or the settings stopped the scan already
    if (!isInGame && $('#host-grid').is(':visible')) {
      snackbarLog('Finished scanning the local network.');
      // Not while the Wake PC dialog waits, which polls its host itself and resumes the polling once it closes
      if (!wolDialogWait) {
        startPollingHosts();
      }
    }
  });
}

function snackbarLog(...args) {
  const translatedMessage = t(...args);
  console.log('%c[index.js, snackbarLog]', 'color: green;', ...args);
  showSnackbarMessage(translatedMessage, 2500);
}

// How long snackbarLogLong() shows a message: the time to read it from the couch, 1.5 s to notice it and 50 ms per
// character of the translated text (about 20 characters a second), at least 5 s, as every message before 2.3.3 (up to
// 70 characters), and at most 15 s (from 270 characters), since the messages that come meanwhile wait in the queue of
// the snackbar
const SNACKBAR_LONG_MIN_MS = 5000;
const SNACKBAR_LONG_MAX_MS = 15000;
const SNACKBAR_LONG_NOTICE_MS = 1500;
const SNACKBAR_LONG_MS_PER_CHARACTER = 50;

// The time that snackbarLogLong() shows a translated message for
function getSnackbarLongTimeout(message) {
  const time = SNACKBAR_LONG_NOTICE_MS + SNACKBAR_LONG_MS_PER_CHARACTER * String(message).length;
  return Math.min(SNACKBAR_LONG_MAX_MS, Math.max(SNACKBAR_LONG_MIN_MS, time));
}

// Show a message that needs time to read, for as long as its translated text takes (getSnackbarLongTimeout())
function snackbarLogLong(...args) {
  const translatedMessage = t(...args);
  console.log('%c[index.js, snackbarLogLong]', 'color: green;', ...args);
  showSnackbarMessage(translatedMessage, getSnackbarLongTimeout(translatedMessage));
}

// Show a message for timeoutMs, e.g. one that is true only until a moment that is known in advance: the countdown of
// 'Shut down or restart the PC' ends when Enter goes to the PC (menus.js)
function snackbarLogFor(timeoutMs, ...args) {
  const translatedMessage = t(...args);
  console.log('%c[index.js, snackbarLogFor]', 'color: green;', ...args);
  showSnackbarMessage(translatedMessage, timeoutMs);
}

// Show a message that is true until an answer comes, for at most timeoutMs: the quit of the app on the PC after 'Shut
// down or restart the PC' can wait 2 minutes for Sunshine (quitAppForPcPower() in menus.js). The next message takes its
// place at once instead of waiting behind it, e.g. the refusal of a start that the user asked for meanwhile, and
// endSnackbarMessage() ends it when the answer comes. Returns the message for that.
function snackbarLogUntilAnswer(timeoutMs, ...args) {
  const translatedMessage = t(...args);
  console.log('%c[index.js, snackbarLogUntilAnswer]', 'color: green;', ...args);
  return showSnackbarMessage(translatedMessage, timeoutMs, true);
}

// The message of snackbarLogUntilAnswer() that shows or waits in the queue, which gives way to the next one, or null
var snackbarMessageUntilAnswer = null;

// Show a message in the snackbar of MDL, after the one that shows and those that wait (its queue), but in place of a
// message of snackbarLogUntilAnswer() (untilAnswer: this is one). Returns the message, for endSnackbarMessage().
function showSnackbarMessage(message, timeoutMs, untilAnswer) {
  var snackbar = document.querySelector('#snackbar').MaterialSnackbar;
  guardSnackbarTimers(snackbar);
  endSnackbarMessage(snackbarMessageUntilAnswer);
  var data = { message: message, timeout: timeoutMs };
  snackbarMessageUntilAnswer = untilAnswer ? data : null;
  snackbar.showSnackbar(data);
  return data;
}

// End one message of showSnackbarMessage() that is no longer true, and only that one: at once while it shows (the next
// one then shows after the fade of 250 ms), and out of the queue while it waits. Unlike dismissSnackbar(), the messages
// that came meanwhile stay, e.g. the refusal of a start while the app on the PC is quit (menus.js).
function endSnackbarMessage(data) {
  var element = document.querySelector('#snackbar');
  var snackbar = element && element.MaterialSnackbar;
  if (!data || !snackbar || !guardSnackbarTimers(snackbar)) {
    return;
  }
  if (snackbarMessageUntilAnswer === data) {
    snackbarMessageUntilAnswer = null;
  }
  var waiting = snackbar.queuedNotifications_.indexOf(data);
  if (waiting >= 0) {
    snackbar.queuedNotifications_.splice(waiting, 1);
  } else {
    snackbar.endShownMessage_(data);
  }
}

// End the message of the snackbar that shows, and drop the ones that wait behind it, for a message that is no longer
// true, e.g. the countdown of 'Shut down or restart the PC' after RETURN: the next message then shows at once (after the
// fade of 250 ms) instead of after the timeout of the one before it. The snackbar of MDL queues every message that comes
// while one shows and has no way to end one early: its timer of each message (displaySnackbar_()) can't be cleared, so
// guardSnackbarTimers(), which showSnackbarMessage() runs, lets the timer of a message that was ended early do nothing.
function dismissSnackbar() {
  var element = document.querySelector('#snackbar');
  var snackbar = element && element.MaterialSnackbar;
  if (!snackbar || !guardSnackbarTimers(snackbar)) {
    return;
  }
  snackbar.queuedNotifications_ = [];
  snackbar.endShownMessage_();
}

// Wrap the timers of the snackbar of MDL once (dismissSnackbar(), endSnackbarMessage()): each shown message gets a
// cleanup of its own, which does nothing once the message ended otherwise, and a message ends once; note which message
// shows; and place each message when it shows (placeSnackbar()). Returns whether the snackbar is wrapped.
function guardSnackbarTimers(snackbar) {
  if (!snackbar) {
    return false;
  }
  if (snackbar.endShownMessage_) {
    return true;
  }
  if (typeof snackbar.displaySnackbar_ !== 'function' || typeof snackbar.cleanup_ !== 'function' ||
    typeof snackbar.showSnackbar !== 'function' || !Array.isArray(snackbar.queuedNotifications_)) {
    return false;
  }
  var display = snackbar.displaySnackbar_;
  var cleanup = snackbar.cleanup_;
  var show = snackbar.showSnackbar;
  // The message that shows: its number, its data (of showSnackbarMessage()), and whether it ends (fades out) already
  var shown = { id: 0, data: null, ending: true };
  // The data that showSnackbar() of MDL gets: it shows a message at once while none shows, the first time or when it
  // takes the message from its queue, and else puts it into the queue
  var next = null;
  var end = function(id) {
    if (id !== shown.id || shown.ending || !snackbar.active) {
      return;
    }
    shown.ending = true;
    cleanup.call(snackbar);
  };
  snackbar.showSnackbar = function(data) {
    next = data;
    try {
      return show.apply(this, arguments);
    } finally {
      next = null;
    }
  };
  snackbar.displaySnackbar_ = function() {
    var id = shown.id + 1;
    shown = { id: id, data: next, ending: false };
    // displaySnackbar_() of MDL binds this.cleanup_ to its timer
    this.cleanup_ = function() {
      end(id);
    };
    placeSnackbar(this.element_);
    display.call(this);
  };
  // End the message that shows, or with data only while that message shows
  snackbar.endShownMessage_ = function(data) {
    if (data === undefined || data === shown.data) {
      end(shown.id);
    }
  };
  return true;
}

// Where the next message shows: while the performance statistics show in a bottom corner, never over them. Beside the
// full statistics, at the bottom of the other side, in the column that they leave free ('left' or 'right'), and above
// the compact line ('raised'); in the middle of the bottom otherwise ('')
function getSnackbarPlace() {
  const overlay = document.getElementById('performance-stats');
  if (isInGame !== true || !overlay) {
    return '';
  }
  const right = overlay.classList.contains('stats-bottom-right');
  if (!right && !overlay.classList.contains('stats-bottom-left')) {
    return '';
  }
  // The level that shows, or else, once the module started the session of the stream, the level that is about to show:
  // a message keeps its place for its whole time, and some come before the first figures (e.g. the codec fallback
  // while the video stream is set up) or while a step of the level waits for them. Before the session (e.g. a failed
  // launch request, while isInGame is still true) nothing is about to show.
  const shown = !!overlay.firstChild && getComputedStyle(overlay).display !== 'none';
  const level = shown ? (overlay.classList.contains('is-compact') ? PERFORMANCE_STATS_COMPACT : PERFORMANCE_STATS_FULL) :
    wasmSessionStarted === true ? getPerformanceStatsLevel() : PERFORMANCE_STATS_OFF;
  if (level === PERFORMANCE_STATS_OFF) {
    return '';
  }
  if (level === PERFORMANCE_STATS_COMPACT) {
    return 'raised';
  }
  return right ? 'left' : 'right';
}

// The places of getSnackbarPlace() other than the middle, each a class 'is-…' of the snackbar (style.css)
const SNACKBAR_PLACES = ['left', 'right', 'raised'];

// Move the snackbar, which is hidden below the screen between two messages, to the place of the next message at once,
// without the slide of its transition, so that it slides in from below there (the wrapper of displaySnackbar_() in
// guardSnackbarTimers())
function placeSnackbar(element) {
  if (!element) {
    return;
  }
  const place = getSnackbarPlace();
  if (SNACKBAR_PLACES.every((name) => element.classList.contains('is-' + name) === (name === place))) {
    return;
  }
  element.style.transition = 'none';
  SNACKBAR_PLACES.forEach((name) => element.classList.toggle('is-' + name, name === place));
  void element.offsetWidth;
  element.style.transition = '';
}

// Handle layout elements when displaying the Hosts view
function showHostsMode() {
  if (typeof setUiView === 'function') {
    setUiView('hosts');
  }
  console.log('%c[index.js, showHostsMode]', 'color: green;', 'Entering "Show Hosts" mode.');
  // Keep the key of the view title, so that a later translation pass translates it instead of resetting it to the app name
  $('#header-title').attr('data-i18n', 'PCs').html(t('PCs'));
  $('#header-logo').show();
  $('#main-header').show();
  $('#appMenuHint').hide();
  $('.nav-menu-parent').show();
  $('#updateAppBtn').show();
  $('#rescanNetworkBtn').show();
  $('#settingsBtn').show();
  $('#supportBtn').show();
  $('#main-content').children().not('#listener, #loadingSpinner, #wasmSpinner').show();
  $('#settings-list').hide();
  $('#game-grid').hide();
  $('#goBackBtn').hide();
  $('#restoreDefaultsBtn').hide();
  $('#quitRunningAppBtn').hide();
  $('#connection-warnings').css('display', 'none');
  $('#performance-stats').css('display', 'none');
  $('#main-content').removeClass('fullscreen');
  $('#listener').removeClass('fullscreen');

  // A press in the app list that still waits for the PC shows nothing any more (appListVisitOf())
  appListVisit++;
  Navigation.start();
  Controller.startWatching();
  Navigation.pop();
  // Stop any existing polls before starting new ones to prevent setInterval leaks.
  // Without this, navigating back to the host view multiple times accumulates
  // duplicate polling intervals for each host, which causes race conditions in
  // _pollCompletionCallbacks and prevents the host from recovering to online.
  stopPollingHosts();
  startPollingHosts();
}

// Show the Hosts grid, right away: the hosts are already in the grid, so there is nothing to wait for
function showHosts() {
  // Stop navigation while the views change
  Navigation.stop();
  // Back on the PC list, a session of the menu of a PC that still reads its app starts nothing (startPcPowerSession())
  endPcPowerSessionStart();

  // Hide the other views and show the main header of the hosts
  $('#main-header').children().hide();
  $('#settings-list, #game-grid').hide();
  $('#wasmSpinner').hide();
  $('#main-header').children().show();

  // Select the host that was opened last, before the Hosts view marks its selection
  selectLastOpenedHost();

  // Navigate to the Hosts view
  showHostsMode();
  Navigation.switch();
}

// Move the selection of the host grid to the card of the host that was opened last (hostChosen() stores it), so that
// coming back from its app list lands on it. Views is a const of navigation.js, which is no property of window, so the
// check is typeof; the cards are the host containers (addHostToGrid()).
function selectLastOpenedHost() {
  var lastOpenedHost = localStorage.getItem('lastOpenedHost');
  if (!lastOpenedHost || typeof Views === 'undefined' || !Views.Hosts || !Views.Hosts.view) {
    return;
  }
  var view = Views.Hosts.view;
  var children = view.func();
  for (var i = 0; i < children.length; i++) {
    if (children[i].id === 'host-container-' + lastOpenedHost) {
      // Move the mark with the selection like ListView.prev()/next() when the grid has it already. Back from the
      // settings, the button of the header (HostsNav) is marked instead, and a mark on the card would show a second
      // selection.
      if (i !== view.index) {
        var wasMarked = !!view.current() && view.current().classList.contains(hoveredClassName);
        unmark(view.current());
        view.index = i;
        if (wasMarked) {
          mark(view.current());
        }
      }
      break;
    }
  }
}

function restoreUiAfterWasmLoad() {
  // Stop navigation before showing the loading screen
  Navigation.stop();

  $('#main-header').children().not('#goBackBtn, #restoreDefaultsBtn, #quitRunningAppBtn').show();
  $('#main-content').children().not('#listener, #wasmSpinner, #settings-list, #game-grid').show();
  $('#wasmSpinner').hide();
  $('#loadingSpinner').css('display', 'none');

  // Navigate to the Hosts view
  Navigation.push(Views.Hosts);
  showHostsMode();
  isStartupUiShown = true;
  // The hosts didn't wait for the threads that only a stream needs, so load them now
  fillThreadPool();
  // Say once that the app ended during the last stream the last time (diagnostics.js)
  reportUnfinishedStream();
  // Set focus to current item and/or scroll to the current host row
  setTimeout(() => Navigation.switch(), 100);
  // Warn once about an Ultra low latency mode left on from before an update of the TV, if the stored settings ask for
  // it (the settings load during the loading screen, so they may have asked already)
  scheduleGameModeUpdateWarning();
  // Tell an existing install once that the default of 'Surround audio quality' changed its surround stream, likewise
  scheduleSurroundQualityNotice();

  // Automatically check for a new update after 10 seconds delay at application startup once every 24 hours
  setTimeout(() => checkForAppUpdatesAtStartup(), 10000);
}

// Handles the selection of a host, manages the connection, pairing process, including error handling
function hostChosen(host, onSuccessCallback) {
  // Ignore a host selection (e.g. from a Smart Hub deep link) while a stream is starting or running. This comes
  // before setting the flag below, so that the flag can't stay set.
  if (isInGame) {
    console.warn('%c[index.js, hostChosen]', 'color: green;', 'Warning: Ignoring the host selection while a stream is active.');
    return;
  }

  // Check if a host is already being opened to prevent concurrent executions
  if (isHostOpening) {
    return;
  }

  // A new choice takes the place of one that still waits for its host to answer (below)
  hostChoiceWait = null;

  // Set the flag to indicate that a host is currently being opened
  isHostOpening = true;

  // Check if a pairing request is already in progress to prevent multiple pairing attempts
  if (isPairingInProgress) {
    // Set the flag to indicate that a host is unable to be opened due to an ongoing pairing request
    isHostOpening = false;
    snackbarLogLong('A pairing request is currently in progress. Please wait for it to timeout or finish before trying again.');
    return;
  }
  // The menu of an app tile belongs to the app list it was opened on, which the app list of this host replaces, e.g.
  // for a Smart Hub tile picked while the menu was open. Close it, so that it neither stays over the new app list or
  // the stream that the tile starts, nor keeps the Stream Menu from opening (isDialogShown() in menus.js).
  closeAppMenu();
  localStorage.setItem('lastOpenedHost', host.serverUid);

  // The host hasn't answered since the start of the app (a stored host is unknown until then, loadHTTPCertsCb()): wait
  // for the first request of its polling, which ends within its timeouts, and then go on as for an online or an offline
  // host. Acting on the state of the last session asked a PC that is off now for its app list and waited for that, and
  // offered Wake PC for a PC that was off then but answers now. Only the latest choice goes on, only while the hosts
  // are still shown without a dialog over them, e.g. not after the user went to the settings meanwhile, and only for a
  // host that is still in the list, not one deleted meanwhile (Delete PC in its menu).
  if (host.online !== true && host.online !== false) {
    isHostOpening = false;
    var wait = { host: host };
    hostChoiceWait = wait;
    console.log('%c[index.js, hostChosen]', 'color: green;', 'Waiting for the first answer of ' + host.hostname + ' before opening it.');
    whenHostStatusKnown(host).then(function() {
      if (hostChoiceWait !== wait) {
        return;
      }
      hostChoiceWait = null;
      if ((host.online === true || host.online === false) && getHostByUid(host.serverUid) === host &&
          $('#host-grid').is(':visible') && !isDialogOpen) {
        hostChosen(host, onSuccessCallback);
      }
    });
    return;
  }

  // If the host is already offline or fails to connect, notify the user.
  if (!host.online) {
    // Set the flag to indicate that a host is unable to be opened due to being offline or failing to connect
    isHostOpening = false;
    // Only show the Wake PC dialog if the user has explicitly enabled per-host Auto WOL toggle. Also for a PC where a
    // device answered with another key than the pinned one (pinnedKeyMismatch): another PC may have got its address
    // while it sleeps, and the dialog finds it at its new address once it wakes (its polls and the scan of the network).
    // 2.3.3 in testing skipped the dialog for it, and OK no longer woke such a PC.
    if (host.autoWolEnabled === true) {
      autoWolDialog(host, function() {
        // Success callback: The host is now online.
        if (onSuccessCallback) {
          onSuccessCallback();
        } else {
          // Re-call hostChosen(host) to proceed normally.
          hostChosen(host);
        }
      });
    } else if (host.pinnedKeyMismatch === true) {
      // Only the user can tell whether it is the PC with new keys (delete it and add it again), another PC with its
      // address while it sleeps (wake it) or at a new address (Rescan network). The app never pairs it again by itself,
      // since such an answer doesn't prove that it comes from the PC.
      console.error('%c[index.js, hostChosen]', 'color: green;', 'Error: ' + host.hostname + ' answers with another key than the one pinned at its pairing.');
      snackbarPinnedKeyMismatch(host);
    } else {
      // Let the user know what to do to bring the host back online and until then, we'll be back to the previous view.
      console.error('%c[index.js, hostChosen]', 'color: green;', 'Error: Connection to host failed or host is offline!');
      snackbarLogLong('Failed to connect to %1$s. Make sure that Sunshine (or another GameStream host) is running on the PC.', host.hostname || t('the PC'));
    }
    return;
  }

  // Avoid delay from other polling during pairing
  stopPollingHosts();

  api = host;
  // If the host is not yet paired or has been removed from the server, go to the pairing flow.
  if (!host.paired) {
    // Continue with the pairing flow
    pairingDialog(host, function() {
      // After pairing the host, save the host object, show the apps, and navigate to the Apps view
      saveHosts();
      Navigation.push(Views.Apps);
      showApps(host).then(() => {
        // Scroll to the current game row
        Navigation.switch();
        // Switch to Apps view
        Navigation.change(Views.Apps);
      }).catch(console.error).finally(() => {
        // Reset the flag to indicate that a host failed to show apps list
        isHostOpening = false;
      });
    }, function() {
      // Reset the flag to indicate that a host failed due to unsuccessful pairing
      isHostOpening = false;
      // Resume background polling after the pairing flow
      startPollingHosts();
    });
  } else {
    // But if the host is already paired and online, then we show the apps and navigate to the Apps view as usual.
    return openPairedHost(host);
  }
}

// Say that a paired PC no longer accepts this TV (HOST_REFUSED_TV_ERROR in utils.js): its pairing was removed or turned
// off on the PC, so it has to be paired again from the PC list, where it shows Unpaired after its next check
function snackbarHostRefusedTv(host) {
  snackbarLogLong('%1$s no longer accepts this TV: its pairing was removed or turned off on the PC. Select it in the list of PCs to pair it again.', host.hostname);
}

// Say that a device answered at the address of a paired PC with another key than the one pinned at its pairing
// (pinnedKeyMismatch of the host): another PC that got its address (while the PC sleeps, or since it got a new one), or
// the PC with new keys, which only the user can tell apart
function snackbarPinnedKeyMismatch(host) {
  snackbarLogLong('%1$s answers with a different key than at its pairing: another PC may have its address now, or Sunshine was set up anew on it. If the PC is asleep, wake it from its options. Otherwise try "Rescan network", and if that doesn\'t help, delete the PC and add it again.', host.hostname);
}

// Show the apps of a paired host that is online and navigate to the Apps view (hostChosen()). Resolves once the app list
// shows, or failed to.
function openPairedHost(host) {
  Navigation.push(Views.Apps);
  return showApps(host).then(() => {
    // Scroll to the current game row
    Navigation.switch();
    // Switch to Apps view
    Navigation.change(Views.Apps);
  }).catch(console.error).finally(() => {
    // Reset the flag to indicate that a host failed to show apps list
    isHostOpening = false;
  });
}

// Handles the change of input mode based on the state of the IP address field mode switch
function handleIpAddressFieldMode() {
  // Finds the existing switch, input field, and select fields elements
  const ipAddressFieldModeSwitch = document.getElementById('ipAddressFieldModeSwitch');
  const ipAddressInputField = document.getElementById('ipAddressInputField');
  const ipAddressSelectFields = document.getElementById('ipAddressSelectFields');
  const ipAddressInput = document.getElementById('ipAddressTextInput');
  const textField = ipAddressInput ? ipAddressInput.closest('.mdl-textfield') : null;

  // Checks if the IP address field mode switch is checked
  if (ipAddressFieldModeSwitch.checked) {
    // Hides the input field and shows the select field
    ipAddressInputField.style.display = 'none';
    ipAddressSelectFields.style.display = 'block';
    if (ipAddressInput && textField) {
      ipAddressInput.setCustomValidity('');
      textField.classList.remove('is-invalid');
    }
  } else {
    // Shows the input field and hides the select field
    ipAddressInputField.style.display = 'block';
    ipAddressSelectFields.style.display = 'none';
    updateIpAddressInputValidationState();
  }
}

// Populates the select IP address fields with options from a specified range
function populateSelectFields(element, start, end, selectedValue) {
  // Iterate through the range from start to end
  for (let i = start; i <= end; i++) {
    // Create a new option element
    const option = document.createElement('option');
    // Set the value and text of the option to the current iteration value
    option.value = i;
    option.text = i;
    // Checks if the current iteration value matches the selected value
    if (i === selectedValue) {
      // Mark the option as selected
      option.selected = true;
    }
    // Append the created option to the select element
    element.appendChild(option);
  }
}

// The ids of the four number fields of the Add PC dialog
const IP_ADDRESS_FIELDS = ['ipAddressField1', 'ipAddressField2', 'ipAddressField3', 'ipAddressField4'];

// The numbers that the number fields of the Add PC dialog start from: the first three numbers of the IPv4 address of
// the TV with a 0, since the PC is nearly always in the same network (e.g. 192.168.178.0 for a TV at 192.168.178.20),
// which leaves one number to set. 192.168.0.0, the start of earlier versions, when the TV doesn't tell its address.
function getDefaultIpAddressNumbers() {
  try {
    const parts = String(webapis.network.getIp()).split('.');
    const isIpv4 = parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
    // Not for an address that is none (0.0.0.0) or the TV itself (127.x.x.x)
    if (isIpv4 && Number(parts[0]) !== 0 && Number(parts[0]) !== 127) {
      return [Number(parts[0]), Number(parts[1]), Number(parts[2]), 0];
    }
  } catch (error) {
    // The address of the TV is unknown
  }
  return [192, 168, 0, 0];
}

// Set the number fields of the Add PC dialog back to the numbers they start from
function resetIpAddressFields() {
  const numbers = getDefaultIpAddressNumbers();
  IP_ADDRESS_FIELDS.forEach((id, i) => {
    document.getElementById(id).value = String(numbers[i]);
  });
}

// Initialize the IP address select fields: the numbers 0 to 255 of each field, with the number it starts from selected
function initIpAddressFields() {
  const numbers = getDefaultIpAddressNumbers();
  IP_ADDRESS_FIELDS.forEach((id, i) => {
    populateSelectFields(document.getElementById(id), 0, 255, numbers[i]);
  });
}

// Mark the resolutions above the panel as unsupported, disable them and add the [Unsupported] label
function filterUnsupportedResolutions() {
  $('.videoResolutionMenu li').each(function() {
    var resData = $(this).data('value');
    if (resData) {
      var resWidth = parseInt(resData.split(':')[0], 10);
      if (resWidth > maxSupportedWidth) {
        $(this).addClass('mdl-menu__item--full-bleed-divider unsupported-resolution');
        $(this).attr('disabled', 'disabled');
      }
    }
  });
  labelUnsupportedResolutions();
}

// Add the [Unsupported] label to the resolutions marked as unsupported. Every translation pass of i18n.js rewrites the
// text of the menu items from their data-i18n key, which drops the label, so this also runs after each one (registered
// in attachListeners()).
function labelUnsupportedResolutions() {
  $('.videoResolutionMenu li.unsupported-resolution').each(function() {
    var resolutionLabel = $(this).attr('data-i18n') ? t($(this).attr('data-i18n')) : $(this).text().trim();
    $(this).text(t('%1$s [Unsupported]', resolutionLabel));
  });
}

// Return the text of a menu item without a note added to it (e.g. by labelVideoCodecSupport()), from its data-i18n key
function getMenuItemLabel(item) {
  return $(item).attr('data-i18n') ? t($(item).attr('data-i18n')) : $(item).text().trim();
}

// Add a note to the AV1 entry of the video codec menu when the decoder check says clearly that the TV can't decode AV1
// (isAv1ReportedUnsupported() in tv_profile.js). It's only a note and AV1 stays selectable, since the check of the
// browser may not mirror the WASM player. Every translation pass of i18n.js rewrites the text of the menu items from
// their data-i18n key, which drops the note, so this also runs after each one (registered in attachListeners()).
function labelVideoCodecSupport() {
  if (!isAv1ReportedUnsupported(videoDecoderProbe)) {
    return;
  }
  console.log('%c[index.js, labelVideoCodecSupport]', 'color: green;', 'The decoder check says that this TV may not decode AV1, labelling its menu entry.');
  $('.videoCodecMenu li[data-value="AV1"]').each(function() {
    $(this).text(t('%1$s (may not be supported by this TV)', getMenuItemLabel(this)));
  });
}

// Get the active network connection type of the TV, which is either 'ethernet', 'wifi' or 'unknown' (see tv_profile.js)
function getActiveConnectionType() {
  return detectConnectionType();
}

// Turn the screensaver of the TV off while streaming and on again afterwards. Samsung asks apps to turn it off during
// playback without remote control input, and a session played only with a gamepad may not count as activity for the
// TV. It's only turned on again after it was turned off here, so that the static menus of the app don't stay on the
// OLED panel, and nothing is requested on TVs without the API.
function setTvScreenSaver(enabled) {
  if (enabled ? tvScreenSaverEnabled !== false : tvScreenSaverEnabled === false) {
    return;
  }
  try {
    if (typeof webapis === 'undefined' || !webapis.appcommon || typeof webapis.appcommon.setScreenSaver !== 'function' || !webapis.appcommon.AppCommonScreenSaverState) {
      return;
    }
    const screenSaverStates = webapis.appcommon.AppCommonScreenSaverState;
    const requestedState = enabled ? screenSaverStates.SCREEN_SAVER_ON : screenSaverStates.SCREEN_SAVER_OFF;
    if (requestedState === undefined) {
      return;
    }
    tvScreenSaverEnabled = enabled;
    webapis.appcommon.setScreenSaver(requestedState, function() {
      console.log('%c[index.js, setTvScreenSaver]', 'color: green;', 'Screensaver of the TV turned ' + (enabled ? 'on' : 'off'));
    }, function(error) {
      console.warn('%c[index.js, setTvScreenSaver]', 'color: green;', 'Warning: Failed to turn the screensaver of the TV ' + (enabled ? 'on' : 'off') + ': ' + (error && error.name) + ' ' + (error && error.message));
    });
  } catch (e) {
    console.warn('%c[index.js, setTvScreenSaver]', 'color: green;', 'Warning: Failed to set the screensaver of the TV: ' + (e && e.name) + ' ' + (e && e.message));
  }
}

// Get the Wi-Fi signal strength of the TV in percent and pass it to the callback function, or null if it's unavailable
function getWifiSignalStrength(callbackFunction) {
  try {
    tizen.systeminfo.getPropertyValue('WIFI_NETWORK', function(wifiNetwork) {
      // Some TVs (e.g. a 2023 model on Tizen 9) report NaN, which is a number too, so only accept a finite value
      if (wifiNetwork && wifiNetwork.status === 'ON' && typeof wifiNetwork.signalStrength === 'number' && isFinite(wifiNetwork.signalStrength)) {
        callbackFunction(Math.max(0, Math.min(100, Math.round(wifiNetwork.signalStrength * 100))));
      } else {
        callbackFunction(null);
      }
    }, function(error) {
      console.warn('%c[index.js, getWifiSignalStrength]', 'color: green;', 'Warning: Failed to get the Wi-Fi signal strength: ' + error.message);
      callbackFunction(null);
    });
  } catch (e) {
    console.warn('%c[index.js, getWifiSignalStrength]', 'color: green;', 'Warning: Failed to get the Wi-Fi signal strength: ' + e);
    callbackFunction(null);
  }
}

// Refresh the Wi-Fi signal strength of the network connection summary at most every 5 seconds, which is called
// for every update of the performance statistics while streaming
function refreshStreamNetworkInfo() {
  if (streamConnectionType !== 'wifi') {
    return;
  }
  const now = Date.now();
  if (now - lastWifiSignalRefreshMs < 5000) {
    return;
  }
  lastWifiSignalRefreshMs = now;
  getWifiSignalStrength(function(signalStrength) {
    if (signalStrength !== null) {
      streamNetworkInfo = t('Network connection: Wi-Fi (signal strength: %1$s percent)', signalStrength);
    }
  });
}

// Update the network connection summary that is shown in the performance statistics while streaming
function updateStreamNetworkInfo() {
  const connectionType = getActiveConnectionType();
  streamConnectionType = connectionType;
  lastWifiSignalRefreshMs = Date.now();
  console.log('%c[index.js, updateStreamNetworkInfo]', 'color: green;', 'Active network connection type: ' + connectionType);
  if (connectionType === 'ethernet') {
    streamNetworkInfo = t('Network connection: Ethernet (Samsung TVs usually have a 100 Mbps port)');
  } else if (connectionType === 'wifi') {
    streamNetworkInfo = t('Network connection: Wi-Fi');
    // Add the signal strength as soon as it's available, since it's retrieved asynchronously
    getWifiSignalStrength(function(signalStrength) {
      if (signalStrength !== null) {
        streamNetworkInfo = t('Network connection: Wi-Fi (signal strength: %1$s percent)', signalStrength);
      }
    });
  } else {
    streamNetworkInfo = '';
  }
}

function isValidPort(port) {
  return Number.isInteger(port) && port > 0 && port <= 65535;
}

function isValidHostAddress(address) {
  if (!address) {
    return false;
  }

  // IPv4 regex
  const ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
  
  // IPv6 regex
  const ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
  
  // Hostname regex (FQDN or short hostname)
  const hostnameRegex = /^(([a-zA-Z0-9]|[a-zA-Z0-9][a-zA-Z0-9\-]*[a-zA-Z0-9])\.)*([A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9\-]*[A-Za-z0-9])$/;

  return ipv4Regex.test(address) || ipv6Regex.test(address) || hostnameRegex.test(address);
}

function isPotentialAddressWithOptionalPort(rawInput) {
  const input = (rawInput || '').trim();
  if (!input) {
    return true;
  }

  // Relaxed validation while typing: allow alphanumeric, dots, hyphens, colons, and brackets
  return /^[a-zA-Z0-9.:\[\]\-]*$/.test(input);
}

function updateIpAddressInputValidationState() {
  const ipAddressInput = document.getElementById('ipAddressTextInput');
  const textField = ipAddressInput ? ipAddressInput.closest('.mdl-textfield') : null;
  const usingSelectFields = $('#ipAddressFieldModeSwitch').prop('checked');

  if (!ipAddressInput || !textField || usingSelectFields) {
    return;
  }

  const inputValue = ipAddressInput.value;
  const isPotentialValue = isPotentialAddressWithOptionalPort(inputValue);

  if (!inputValue.trim()) {
    ipAddressInput.setCustomValidity('');
    textField.classList.remove('is-invalid');
    return;
  }

  if (isPotentialValue) {
    ipAddressInput.setCustomValidity('');
    textField.classList.remove('is-invalid');
  } else {
    ipAddressInput.setCustomValidity('invalid-host');
    textField.classList.add('is-invalid');
  }
}

function parseHostAndPortInput(rawInput) {
  const input = (rawInput || '').trim();

  if (!input) {
    return { valid: false, error: t('Please enter a valid PC address!') };
  }

  let hostPart = input;
  let portPart = '';

  // Check for IPv6 with port like [fe80::1]:47989
  const ipv6PortMatch = input.match(/^\[(.*)\]:(\d+)$/);
  // Check for IPv6 surrounded by brackets without port like [fe80::1]
  const ipv6BracketMatch = input.match(/^\[(.*)\]$/);
  
  if (ipv6PortMatch) {
    hostPart = ipv6PortMatch[1];
    portPart = ipv6PortMatch[2];
  } else if (ipv6BracketMatch) {
    hostPart = ipv6BracketMatch[1];
  } else {
    // Check if it has a port but is not an IPv6 address
    const firstColon = input.indexOf(':');
    const lastColon = input.lastIndexOf(':');
    
    if (firstColon > 0 && firstColon === lastColon) {
      hostPart = input.substring(0, firstColon).trim();
      portPart = input.substring(firstColon + 1).trim();
    } else {
      hostPart = input;
    }
  }

  if (!hostPart) {
    return { valid: false, error: t('Please enter a valid PC address!') };
  }

  if (!isValidHostAddress(hostPart)) {
    return { valid: false, error: t('Please enter a valid PC address!') };
  }

  if (portPart) {
    if (!/^\d{1,5}$/.test(portPart)) {
      return { valid: false, error: t('Port must be a numeric value between 1 and 65535!') };
    }

    const parsedPort = parseInt(portPart, 10);
    if (!isValidPort(parsedPort)) {
      return { valid: false, error: t('Please enter a valid port number between 1 and 65535!') };
    }

    return { valid: true, addr: hostPart, port: parsedPort };
  }

  return { valid: true, addr: hostPart, port: 47989 };
}

// Number of the latest connection request of the Add PC dialog, which the answer to an earlier or cancelled one is
// ignored by, initial value is 0
var addHostAttempt = 0;

// If the `Add PC +` is selected on the host grid, then show the 
// Add PC dialog to enter the connection details for the host PC
function addHostDialog() {
  if (typeof window.abortSubnetScan === 'function') window.abortSubnetScan();
  // Find the existing overlay and dialog elements
  var addHostOverlay = document.querySelector('#addHostDialogOverlay');
  var addHostDialog = document.querySelector('#addHostDialog');
  
  // Show the dialog and push the view, which opens on the address (its first item) whatever was selected the last time
  addHostOverlay.style.display = 'flex';
  addHostDialog.showModal();
  isDialogOpen = true;
  Views.AddHostDialog.view.index = 0;
  Navigation.push(Views.AddHostDialog);
  updateIpAddressInputValidationState();
  // Remove focus from any current active element
  document.activeElement.blur();

  // The Continue button is disabled while the request to the address is on its way, and only then. It used to turn
  // disabled 2 seconds after the press for 12 seconds, whatever became of the request, so that it was dead right after
  // the message of a failed attempt.
  var setAddHostPending = function(pending) {
    $('#continueAddHost').toggleClass('mdl-button--disabled', pending).prop('disabled', pending);
  };

  // Cancel the operation if the Cancel button is pressed
  $('#cancelAddHost').off('click');
  $('#cancelAddHost').on('click', function() {
    console.log('%c[index.js, addHostDialog]', 'color: green;', 'Closing app dialog and returning.');
    // The answer to a request that is still on its way no longer counts
    addHostAttempt++;
    addHostOverlay.style.display = 'none';
    addHostDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    // Re-enable the Continue button after canceling the operation
    setAddHostPending(false);
    // Clear the input field after canceling the operation
    $('#ipAddressTextInput').val('');
    updateIpAddressInputValidationState();
    resetIpAddressFields();
  });

  // Send a connection request if the Continue button is pressed
  $('#continueAddHost').off('click');
  $('#continueAddHost').on('click', function() {
    console.log('%c[index.js, addHostDialog]', 'color: green;', 'Adding host, closing app dialog, and returning.');
    // Get the IP address value from the input field or select fields
    var inputHost;
    if ($('#ipAddressFieldModeSwitch').prop('checked')) {
      var ipAddressField1 = $('#ipAddressField1').val();
      var ipAddressField2 = $('#ipAddressField2').val();
      var ipAddressField3 = $('#ipAddressField3').val();
      var ipAddressField4 = $('#ipAddressField4').val();
      inputHost = ipAddressField1 + '.' + ipAddressField2 + '.' + ipAddressField3 + '.' + ipAddressField4;
    } else {
      inputHost = $('#ipAddressTextInput').val();
    }
    // Get the IP address and port from the input and validate them
    var parsedHostInput;
    if ($('#ipAddressFieldModeSwitch').prop('checked')) {
      // Select fields only provide IP octets, so always use default HTTP port
      parsedHostInput = { valid: true, addr: inputHost, port: 47989 };
    } else {
      parsedHostInput = parseHostAndPortInput(inputHost);
    }
    // If the input is invalid, show an error message and return early
    if (!parsedHostInput.valid) {
      snackbarLog(parsedHostInput.error);
      return;
    }
    // Disable the Continue button to prevent multiple connection requests, until this one is answered
    var attempt = ++addHostAttempt;
    setAddHostPending(true);
    // Send a connection request to the Host object based on the given IP address
    var _nvhttpHost = new NvHTTP(parsedHostInput.addr, myUniqueid, parsedHostInput.addr);
    _nvhttpHost.httpPort = parsedHostInput.port;
    console.log('%c[index.js, addHostDialog]', 'color: green;', 'Sending connection request to host address ' + _nvhttpHost.hostname);
    _nvhttpHost.refreshServerInfoAtAddress(parsedHostInput.addr).then(function(success) {
      // The dialog was cancelled meanwhile (or opened again), so this answer came too late
      if (attempt !== addHostAttempt) {
        console.log('%c[index.js, addHostDialog]', 'color: green;', 'Ignoring the answer of a cancelled connection request.');
        return;
      }
      snackbarLog('Connecting to %1$s...', _nvhttpHost.hostname);
      // Close the dialog if the user has provided the IP address
      console.log('%c[index.js, addHostDialog]', 'color: green;', 'Closing app dialog and returning.');
      addHostOverlay.style.display = 'none';
      addHostDialog.close();
      isDialogOpen = false;
      Navigation.pop();
      // Avoid delay from other polling during pairing
      stopPollingHosts();
      // Check if we already have record of this host. If so, we'll
      // need the PPK string to ensure our pairing status is accurate.
      // The address is cleared once the PC is paired: after a pairing that failed (e.g. a wrong PIN) the dialog opens
      // with it again, for the next attempt
      var clearEnteredAddress = function() {
        $('#ipAddressTextInput').val('');
        updateIpAddressInputValidationState();
        resetIpAddressFields();
      };
      var knownHost = getHostByUid(_nvhttpHost.serverUid);
      if (knownHost != null) {
        // Update the addresses
        knownHost.address = _nvhttpHost.address;
        knownHost.userEnteredAddress = _nvhttpHost.userEnteredAddress;
        knownHost.httpPort = _nvhttpHost.httpPort;
        // Use the host in the array directly to ensure the PPK propagates after pairing
        pairingDialog(knownHost, function() {
          saveHosts();
          startPollingHosts();
          clearEnteredAddress();
        }, function() {
          // Resume background polling after the pairing flow
          startPollingHosts();
        });
      } else {
        pairingDialog(_nvhttpHost, function() {
          // Add the host to the grid after successful pairing
          addHostToGrid(_nvhttpHost);
          saveHosts();
          startPollingHosts();
          clearEnteredAddress();
        }, function() {
          // Resume background polling after the pairing flow
          startPollingHosts();
        });
      }
      // Re-enable the Continue button after successful processing
      setAddHostPending(false);
    }.bind(this), function(failure) {
      if (attempt !== addHostAttempt) {
        return;
      }
      console.error('%c[index.js, addHostDialog]', 'color: green;', 'Error: Failed API object:\n', _nvhttpHost, '\n' + _nvhttpHost.toString()); // Logging both object (for console) and toString-ed object (for text logs)
      snackbarLogLong('Failed to connect to %1$s. Make sure that Sunshine (or another GameStream host) is running on the PC.', _nvhttpHost.hostname || t('the PC'));
      // Re-enable the Continue button after failure processing, with the focus that a disabled button loses. The
      // address stays as it was entered, so that a wrong number can be corrected instead of entering all of them again.
      setAddHostPending(false);
      Navigation.switch();
    }.bind(this));
  });
}

// Show the Pairing dialog before pairing with the given NvHTTP host object. Returns whether the pairing was successful or failed.
function pairingDialog(nvhttpHost, onSuccess, onFailure) {
  if (typeof window.abortSubnetScan === 'function') window.abortSubnetScan();
  if (!onFailure) {
    onFailure = function() {}
  }

  if (!pairingCert) {
    console.warn('%c[index.js, pairingDialog]', 'color: green;', 'Warning: Pairing certificate is not generated yet. Please ensure Wasm is initialized properly!');
    snackbarLogLong('Something went wrong with the pairing certificate. Please try pairing with the host PC again.');
    onFailure();
    return;
  }

  nvhttpHost.pollServer(function(returnedNvHTTPHost) {
    if (!returnedNvHTTPHost.online) {
      console.error('%c[index.js, pairingDialog]', 'color: green;', 'Error: Failed to connect to ' + nvhttpHost.hostname + '. Ensure your host PC is online!', nvhttpHost, '\n' + nvhttpHost.toString()); // Logging both object (for console) and toString-ed object (for text logs)
      // A device answered with another key than the pinned one (e.g. Add PC of a known PC that got new keys): no pairing
      // with it, and its own message
      if (returnedNvHTTPHost.pinnedKeyMismatch === true) {
        snackbarPinnedKeyMismatch(nvhttpHost);
      } else {
        snackbarLogLong('Failed to connect to %1$s. Make sure that Sunshine (or another GameStream host) is running on the PC.', nvhttpHost.hostname || t('the PC'));
      }
      onFailure();
      return;
    }

    if (nvhttpHost.paired) {
      onSuccess();
      return;
    }

    // A PC that runs an app is paired as well: Sunshine pairs while it streams, as moonlight-embedded (f021439),
    // moonlight-qt and moonlight-android try it. Up to 2.3.2 the dialog refused before any request, with a message that
    // asked to quit the app, which a TV that isn't paired can't do. A failure below still names the running app.

    // Find the existing overlay and dialog elements
    var pairingOverlay = document.querySelector('#pairingDialogOverlay');
    var pairingDialog = document.querySelector('#pairingDialog');
    var randomNumber = generatePairingPin();

    // Rollback to 'Cancel' button text when opening
    $('#cancelPairing').attr('data-i18n', 'Cancel').text(t('Cancel'));

    // Change the dialog text element to include the random PIN number, in bold (style.css shows it large)
    $('#pairingDialogText').html(
      t('Please enter the following PIN on the target PC: %1$s<br><br>', '<b>' + randomNumber + '</b>') + 
      t('If your host PC is running Sunshine, navigate to the Sunshine Web UI to enter the PIN.<br><br>') + 
      t('This dialog will close once the pairing is complete.')
    );

    // Show the dialog and push the view
    pairingOverlay.style.display = 'flex';
    pairingDialog.showModal();
    isDialogOpen = true;
    Navigation.push(Views.PairingDialog);

    isPairingInProgress = true;
    wasPairingCanceled = false;

    // Cancel the operation if the Cancel button is pressed
    $('#cancelPairing').off('click');
    $('#cancelPairing').on('click', function() {
      console.log('%c[index.js, pairingDialog]', 'color: green;', 'Closing app dialog and returning.');
      sendMessage('cancelRequest', []);
      wasPairingCanceled = true;
      pairingOverlay.style.display = 'none';
      pairingDialog.close();
      isDialogOpen = false;
      Navigation.pop();
    });

    // The PIN stays out of the log
    console.log('%c[index.js, pairingDialog]', 'color: green;', 'Sending pairing request to ' + nvhttpHost.hostname);
    nvhttpHost.pair(randomNumber).then(function() {
      isPairingInProgress = false;
      snackbarLog('Successfully paired with %1$s', nvhttpHost.hostname);
      // Close the dialog if the pairing was successful
      console.log('%c[index.js, pairingDialog]', 'color: green;', 'Closing app dialog and returning.');
      pairingOverlay.style.display = 'none';
      pairingDialog.close();
      isDialogOpen = false;
      Navigation.pop();
      onSuccess();
    }, function(failedPairing) {
      isPairingInProgress = false;
      if (wasPairingCanceled) {
        console.log('%c[index.js, pairingDialog]', 'color: green;', 'Ignored pairing failure due to cancellation.');
        // Still let the caller recover, so the host can be selected again and the hosts are polled again
        onFailure();
        return;
      }
      console.error('%c[index.js, pairingDialog]', 'color: green;', 'Error: Failed API object:\n', nvhttpHost, '\n' + nvhttpHost.toString()); // Logging both object (for console) and toString-ed object (for text logs)
      snackbarLog('Failed to pair with %1$s', nvhttpHost.hostname);
      // Keep the modal opened, but change the button for "Close" (also for the translation pass of a change of the language)
      $('#cancelPairing').attr('data-i18n', 'Close').text(t('Close'));

      // Change the dialog text element to include the hostname and display why the pairing failed: a wrong PIN first,
      // then the general text for a pairing that the PC didn't confirm (PAIRING_NOT_CONFIRMED_ERROR of utils.js: it
      // took the PIN and then refused the certificate of the TV, which no running app explains), then, on a PC that runs
      // an app, that app (GeForce Experience can't pair while it streams, Sunshine can), else the general text
      if (String(failedPairing) === '-7') {
        // GS_PIN_WRONG of libgamestream/errors.h: the host answered with a hash that doesn't match the PIN (gs_pair())
        $('#pairingDialogText').html(t('Error: The PIN entered on %1$s was wrong.<br><br>Please try pairing with the PC again and enter the new PIN.', escapeHTML(nvhttpHost.hostname)));
      } else if (failedPairing !== PAIRING_NOT_CONFIRMED_ERROR && nvhttpHost.currentGame != 0) {
        $('#pairingDialogText').html(t('Error: %1$s is currently busy!<br><br>You must stop the running app in order to pair with the PC.', escapeHTML(nvhttpHost.hostname)));
      } else {
        $('#pairingDialogText').html(t('Error: Failed to pair with %1$s.<br><br>Please try pairing with the PC again.', escapeHTML(nvhttpHost.hostname)));
      }
      onFailure();
    });
  });
}

// How often the Wake PC dialog sends the Wake-on-LAN request again while it waits for the host
var WOL_RESEND_INTERVAL_MS = 10000;
// How often at most the Wake PC dialog scans the local network for the host (254 requests, about 4 seconds), which may
// come back at a new address: when it opens, then before a poll once this long passed since the last scan. Up to
// 2.3.4 it scanned before every poll, back to back.
var WOL_SCAN_INTERVAL_MS = 30000;
// After how long (in ms) the Wake PC dialog adds what to check on the PC when it still doesn't answer: Wake-on-LAN in
// its BIOS or UEFI and in its network adapter, and that Sunshine starts with the PC
var WOL_HINT_DELAY_MS = 90000;

function autoWolDialog(host, onSuccess, onCancel) {
  var autoWolOverlay = document.querySelector('#autoWolDialogOverlay');
  var autoWolDialog = document.querySelector('#autoWolDialog');

  // Reset the button text to their default state
  $('#cancelAutoWol').html(t('Cancel'));
  // The dialog opens on Cancel, its second item: on the switch above it, OK turned on 'Always wake this PC
  // automatically' for a user who only wanted to close the dialog
  Views.AutoWolDialog.view.index = 1;

  // Set the checkbox state based on the host's autoWolEnabled property
  if (host.autoWolEnabled === true) {
    document.querySelector('#autoWolCheckboxBtn').MaterialSwitch.on();
  } else {
    document.querySelector('#autoWolCheckboxBtn').MaterialSwitch.off();
  }

  // Attach onchange event listener to the Auto WOL checkbox
  $('#autoWolCheckboxSwitch').off('change');
  $('#autoWolCheckboxSwitch').on('change', function() {
    host.autoWolEnabled = $(this).prop('checked');
    console.log('%c[index.js, autoWolDialog]', 'color: green;', 'Host autoWolEnabled set to: ' + host.autoWolEnabled);
    saveHosts();
  });

  autoWolOverlay.style.display = 'flex';
  autoWolDialog.showModal();
  isDialogOpen = true;
  // It ignores an OK right after it opened (navigation.js): the second press of a double OK on the PC or on Wake PC
  // landed on Cancel and closed it at once, and nothing waited for the PC any more
  Navigation.guardAccept(Views.AutoWolDialog);
  Navigation.push(Views.AutoWolDialog);
  focusElement('cancelAutoWol');
  // The dialog polls its host itself, so the polling of the hosts pauses while it waits, as during a scan of the
  // network (rescanNetwork()): both together with the scans of the dialog can exhaust the network stack of the TV. It
  // resumes once the dialog closed and the hosts show (resumeHostPolling below).
  stopPollingHosts();

  var isPolling = true;
  var isClosed = false;
  var pollTimeout = null;
  var resendTimer = null;
  var hintTimer = null;
  // When the dialog scanned the network last (Date.now()), or null before its first scan
  var lastScanAt = null;
  var hasFailed = false;
  // The error of a failed request, which the Cancel/OK button logs. It lives here, since the button handler threw a
  // ReferenceError after a failure while it was declared in the catch handler below, and the dialog stayed open.
  var errorMessage = '';

  var stopPollingTasks = function() {
    isPolling = false;
    if (pollTimeout) clearTimeout(pollTimeout);
    if (resendTimer) clearInterval(resendTimer);
    if (hintTimer) clearTimeout(hintTimer);
    if (typeof abortSubnetScan === 'function') abortSubnetScan();
  };

  // Resume the polling of the hosts once the dialog closed, if the hosts show and nothing else took over: not when the
  // host that woke up opens now (hostChosen() stops the polling for its app list or its pairing) or a stream starts
  var resumeHostPolling = function() {
    if (!isInGame && !isHostOpening && !isDialogOpen && $('#host-grid').is(':visible')) {
      startPollingHosts();
    }
  };

  // Close the dialog once, and only then stop its tasks (as upstream does since 0a35dfd)
  var cleanup = function() {
    if (isClosed) return;
    isClosed = true;
    if (wolDialogWait === wait) wolDialogWait = null;
    autoWolOverlay.style.display = 'none';
    autoWolDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    stopPollingTasks();
  };

  // The host is online: close the dialog and go on. Its own poll reports this, and so does the background polling of
  // the hosts (onBackgroundPollResult()), whose poll can be the first to reach the host.
  var onHostOnline = function(returnedHost) {
    if (isClosed) return;
    console.log('%c[index.js, autoWolDialog]', 'color: green;', host.hostname + ' is online, closing the Wake PC dialog.');
    cleanup();
    if (onSuccess) onSuccess();
    resumeHostPolling();

    // Instantly update the UI to remove the offline styling
    updateHostStatusIndicator(returnedHost);
  };
  var wait = { host: host, onOnline: function() { onHostOnline(host); } };
  wolDialogWait = wait;

  var sendWakeRequest = function() {
    $('#autoWolDialogText').html(t('Sending a Wake-on-LAN request to %1$s...', escapeHTML(host.hostname)));
    // A PC that should have shut down answers once it woke, which the check of menus.js whether it is still on would
    // take for a PC that hasn't shut down: the check is dropped before the request (forgetPcStillOnCheck()), whatever
    // the request answers, since another device may wake the PC as well. The requests sent again below follow it.
    if (typeof forgetPcStillOnCheck === 'function') forgetPcStillOnCheck(host);

    host.sendWOL().then(function(msg) {
      // The dialog was closed while the request was being sent
      if (!isPolling) return;
      if (msg) console.log('%c[index.js, autoWolDialog]', 'color: green;', msg);
      $('#autoWolDialogText').html(
        t('Wake-on-LAN request sent to %1$s.', escapeHTML(host.hostname)) + '<br><br>' +
        t('Waiting for the host PC to wake up and connect to the network...')
      );

      // Say what to check on the PC when it still doesn't answer after a while; the dialog keeps waiting until Cancel
      // or until the PC answers
      hintTimer = setTimeout(function() {
        if (!isPolling) return;
        console.log('%c[index.js, autoWolDialog]', 'color: green;', host.hostname + ' hasn\'t answered ' + Math.round(WOL_HINT_DELAY_MS / 1000) + ' seconds after the Wake-on-LAN request.');
        $('#autoWolDialogText').html(
          t('Wake-on-LAN request sent to %1$s.', escapeHTML(host.hostname)) + '<br><br>' +
          t('Waiting for the host PC to wake up and connect to the network...') + '<br><br>' +
          t('%1$s hasn\'t answered yet. Check that Wake-on-LAN is on in its BIOS or UEFI and in the settings of its network adapter, and that Sunshine starts with the PC.', escapeHTML(host.hostname))
        );
      }, WOL_HINT_DELAY_MS);

      // Send the request again now and then while waiting, for a packet that a network card in deep sleep, a switch
      // that only just woke up or the Wi-Fi of the TV missed
      resendTimer = setInterval(function() {
        host.sendWOL().then(function(resendMsg) {
          if (resendMsg) console.log('%c[index.js, autoWolDialog]', 'color: green;', 'Sent the Wake-on-LAN request again: ' + resendMsg);
        }, function(error) {
          console.warn('%c[index.js, autoWolDialog]', 'color: green;', 'Warning: Failed to send the Wake-on-LAN request again: ' + error);
        });
      }, WOL_RESEND_INTERVAL_MS);

      var pollLoop = function() {
        if (!isPolling) return;

        // Sweep the subnet now and then to catch the host if it wakes up with a new DHCP IP: when the dialog opens, and
        // then at most every WOL_SCAN_INTERVAL_MS
        var isScanDue = lastScanAt === null || Date.now() - lastScanAt >= WOL_SCAN_INTERVAL_MS;
        if (isScanDue) {
          lastScanAt = Date.now();
        }
        var scanPromise = (isScanDue && typeof startSubnetScanner === 'function')
          ? Promise.resolve(startSubnetScanner()).catch(function(e){
              console.warn('%c[index.js, autoWolDialog]', 'color: orange;', 'Subnet scan failed during WOL wait, continuing to poll:', e);
            })
          : Promise.resolve();

        scanPromise.then(function() {
          if (!isPolling) return; // In case the dialog was closed during the scan
          
          host.pollServer(function(returnedHost) {
            if (!isPolling) return; // In case the dialog was closed while pollServer was running

            if (returnedHost.online) {
              onHostOnline(returnedHost);
            } else {
              // Wait 1 second AFTER the previous poll finished before starting the next one.
              // This prevents rapid CPU spinning if the network drops temporarily and requests 
              // fail instantly, while still keeping the WOL check feeling responsive.
              pollTimeout = setTimeout(pollLoop, 1000);
            }
          });
        });
      };

      // Kick off the sequential polling loop
      pollLoop();

    }).catch(function(error) {
      hasFailed = true;
      stopPollingTasks();

      errorMessage = typeof error === 'string' ? error : (error && error.message ? error.message : 'Unknown error');
      var translatedError = replaceKnownWolErrorLabels(errorMessage);
      // Some TVs can't send the request at all (e.g. 'Failed to create socket', upstream issue 31), so point to another
      // way to wake the PC
      $('#autoWolDialogText').html(
        t('Failed to send Wake-on-LAN request to %1$s!', escapeHTML(host.hostname)) + '<br><br>' +
        t('Error: %1$s', translatedError) + '<br><br>' +
        t('You can wake the PC with another device instead, e.g. with a Wake-on-LAN app on a phone.')
      );
      // Change the button text to "OK" to indicate that the user can acknowledge the failure
      $('#cancelAutoWol').html(t('OK'));
      // Select OK, so that OK on the remote closes the dialog, also when the selection moved up to the Auto-WOL switch
      // meanwhile
      if (!isClosed) {
        var wolView = Views.AutoWolDialog.view;
        if (elementId(wolView.current()) !== 'cancelAutoWol') {
          wolView.next();
        }
        focusElement('cancelAutoWol');
      }
    });
  };

  $('#cancelAutoWol').off('click');
  $('#cancelAutoWol').on('click', function() {
    if (hasFailed) {
      console.error('%c[index.js, autoWolDialog]', 'color: green;', 'Wake-on-LAN request failed: ' + errorMessage);
    } else {
      console.log('%c[index.js, autoWolDialog]', 'color: green;', 'Wake-on-LAN request canceled by user.');
    }
    cleanup();
    if (onCancel) onCancel();
    resumeHostPolling();
  });

  // Send wake request immediately since user explicitly opened the Wake PC menu
  sendWakeRequest();
}

// Add the new NvHTTP Host object inside the host grid
function addHostToGrid(host, ismDNSDiscovered) {
  // Create the host container with the appropriate attributes for the host card
  var hostContainer = $('<div>', {
    id: 'host-container-' + host.serverUid,
    class: 'host-container mdl-card mdl-shadow--4dp',
    role: 'link',
    tabindex: 0,
    'aria-label': host.hostname
  });

  // Create the host cell to serve as a holder for the host box
  var hostCell = $('<div>', {
    id: 'host-' + host.serverUid,
    class: 'mdl-card__title mdl-card--expand'
  });

  // Create the host title wrapper to hold the host title text
  var hostTitle = $('<div>', {
    class: 'host-title mdl-card__title-text'
  });

  // Create the host text placeholder that will contain the host name
  var hostText = $('<span>', {
    class: 'host-text',
    text: host.hostname
  });

  // Create the host menu button with the appropriate attributes for the host menu
  var hostMenu = $('<div>', {
    id: 'hostMenuButton-' + host.serverUid,
    class: 'host-menu',
    role: 'button',
    tabindex: 0,
    'aria-label': host.hostname + ' menu'
  });

  // Create the host center icon to indicate the host's status (online/offline/unpaired)
  var hostStatusIndicator = $('<i>', {
    id: 'host-status-' + host.serverUid,
    class: 'host-center-icon'
  });

  // Append the host text to the host title wrapper
  hostTitle.append(hostText);

  // Handle animation state based on host title text length
  if (host.hostname.length <= 26) {
    // For host title text of 26 characters or less, disable scrolling text animation
    hostText.addClass('disable-animation');
  } else {
    // For host title text longer than 26 characters, enable scrolling text animation
    hostText.removeClass('disable-animation');
  }

  // Append the host title to the host cell
  hostCell.append(hostTitle);

  // Append the host cell to the host container
  hostContainer.append(hostCell);

  // Append the host menu button to the host container
  hostContainer.append(hostMenu);

  // Append the host status indicator to the host container
  hostContainer.append(hostStatusIndicator);

  // Add the icon tile, the status chips and the options icon of the card (launcher.js)
  if (typeof Launcher !== 'undefined') {
    Launcher.decorateHostCard(hostContainer[0], host);
  }

  // Attach the click event listener to the host container
  hostContainer.off('click');
  hostContainer.on('click', function() {
    // Prevent further clicks
    if (isClickPrevented) {
      return;
    }
    // Block subsequent clicks immediately
    isClickPrevented = true;
    lastHostClickAt = performance.now();
    // Select the host when the Click key is pressed
    hostChosen(host);
    // Reset the click flag after 2 second delay
    setTimeout(() => isClickPrevented = false, 2000);
  });

  // Attach the click event listener to the host menu button
  hostMenu.off('click');
  hostMenu.on('click', function(e) {
    // Prevent the click event from propagating to the host container
    e.stopPropagation();
    // Select the host menu button when the Click key is pressed
    hostMenuDialog(host);
  });

  // Append the host container to the host grid
  $('#host-grid').append(hostContainer);

  // Set initial status, now that the card is in the page and can be found by its ID
  updateHostStatusIndicator(host);

  // Store the host object in the hosts array using its server UID as the key
  hosts[host.serverUid] = host;

  // Update the host's external IPv4 address if it was discovered via mDNS
  if (ismDNSDiscovered) {
    hosts[host.serverUid].updateExternalAddressIP4();
  }
}

// Function to correctly update and store the valid MAC address of the host in IndexedDB
function updateMacAddress(host) {
  getData('hosts', function(previousValue) {
    var dbHosts = previousValue.hosts != null ? previousValue.hosts : {};
    if (host.macAddress != '00:00:00:00:00:00') {
      if (dbHosts[host.serverUid] && dbHosts[host.serverUid].macAddress != host.macAddress) {
        console.log('%c[index.js, updateMacAddress]', 'color: green;', 'Updated MAC address for host ' + host.hostname + ' from ' + dbHosts[host.serverUid].macAddress + ' to ' + host.macAddress);
        if (hosts[host.serverUid]) {
          hosts[host.serverUid].macAddress = host.macAddress;
        }
        saveHosts();
      }
    }
  });
}

// Push the view of a dialog that confirms an action that can't be undone (quit the running app, delete hosts, restore
// the default settings, apply the optimal settings) or that leaves the app (exit or restart Moonlight, since 2.3.5)
// with the focus on No or Cancel, its second button, so that an OK pressed by mistake doesn't confirm it
function pushConfirmationView(view) {
  view.view.index = 1;
  Navigation.push(view);
}

// Show the Host Menu dialog with host button options
function hostMenuDialog(host) {
  // The menu opens once: a second CH+, Play/Pause or Select before it showed otherwise put a second menu over it
  if (document.getElementById('hostMenuDialogOverlay-' + host.serverUid)) {
    return;
  }
  // Create an overlay for the dialog and append it to the body
  var hostMenuDialogOverlay = $('<div>', {
    id: 'hostMenuDialogOverlay-' + host.serverUid,
    class: 'dialog-overlay'
  }).appendTo(document.body);

  // Create the dialog element and append it to the overlay, a list with icons like the app menu (menus.js)
  var hostMenuDialog = $('<dialog>', {
    id: 'hostMenuDialog-' + host.serverUid,
    class: 'overlay-menu host-menu-dialog'
  }).appendTo(hostMenuDialogOverlay);

  // Add the dialog title with the host's name
  $('<h3>', {
    id: 'hostMenuDialogTitle-' + host.serverUid,
    class: 'overlay-menu-title',
    text: host.hostname
  }).appendTo($('<div>', { class: 'overlay-menu-header' }).appendTo(hostMenuDialog));

  // A menu entry with a stroke icon of the sprite in index.html
  var hostMenuItem = function(id, icon, text, className) {
    return $('<button>', {
      type: 'button',
      id: id,
      class: 'overlay-menu-item' + (className ? ' ' + className : '')
    }).html('<svg class="overlay-menu-icon icon" aria-hidden="true"><use xlink:href="#i-' + icon + '"/></svg>')
      .append($('<span>', { class: 'overlay-menu-label', text: text }));
  };

  // The entries of the menu, in their order. An entry that can't run for the state of the host (Refresh apps of a host
  // that is offline or not paired, whose app list can't be asked; Wake PC of one that is online) is left out instead of
  // showing disabled, so the focus never lands on it, and the red Delete PC comes after the harmless entries. While the
  // state is still unknown (right after the start of the app), Wake PC shows: its dialog closes at once if the PC turns
  // out to be on, and Refresh apps needs it.
  var hostMenuDialogOptions = [
    {
      id: 'refreshApps-' + host.hostname,
      icon: 'refresh',
      text: t('Refresh apps'),
      shown: host.online === true && host.paired === true,
      action: function() {
        refreshHostApps(host);
      }
    },
    {
      id: 'wakeHost-' + host.hostname,
      icon: 'power',
      text: t('Wake PC'),
      shown: host.online !== true,
      action: function() {
        // Check if MAC is randomized
        if (isRandomMacAddress(host.macAddress)) {
          // Show warning dialog for randomized MAC addresses
          setTimeout(() => wakeOnLanWarningDialog(host), 100);
        } else {
          // Send a Wake-on-LAN request to the target host
          setTimeout(() => autoWolDialog(host, function() {}, function() {}), 100);
        }
      }
    },
    {
      id: 'viewDetails-' + host.hostname,
      icon: 'info',
      text: t('View Details'),
      shown: true,
      action: function() {
        // View details of the selected host
        setTimeout(() => hostDetailsDialog(host), 100);
      }
    },
    {
      // Shut down or restart the PC through a short stream of its own (pcPowerDialog()), only for a PC that is online
      // and paired: GameStream has no command for it without a stream
      id: 'powerHost-' + host.hostname,
      icon: 'power',
      class: 'is-danger',
      text: t('Shut down or restart the PC…'),
      shown: host.online === true && host.paired === true,
      action: function() {
        setTimeout(() => pcPowerDialog(host), 100);
      }
    },
    {
      id: 'deleteHost-' + host.hostname,
      icon: 'trash',
      // Destructive, in red
      class: 'is-danger',
      text: t('Delete PC'),
      shown: true,
      action: function() {
        // Remove the selected host from the list
        setTimeout(() => deleteHostDialog(host), 100);
      }
    },
  ].filter(function(menuOption) {
    return menuOption.shown;
  });

  // Loop through each option to create a button in the dialog
  hostMenuDialogOptions.forEach(function(menuOption) {
    var hostMenuDialogOption = hostMenuItem(menuOption.id, menuOption.icon, menuOption.text, menuOption.class);
    // Trigger the action if the Option button is pressed
    hostMenuDialogOption.off('click');
    hostMenuDialogOption.click(function() {
      Navigation.pop();
      menuOption.action();
      $(hostMenuDialogOverlay).css('display', 'none');
      hostMenuDialog[0].close();
      hostMenuDialogOverlay.remove();
      isDialogOpen = false;
    });
    // Append the button to the dialog
    hostMenuDialogOption.appendTo(hostMenuDialog);
  });

  // Create and set up the Close button, the last entry
  var closeHostMenuDialog = hostMenuItem('closeHostMenu', 'close', t('Close'));

  // Close the dialog if the Close button is pressed
  closeHostMenuDialog.off('click');
  closeHostMenuDialog.click(function() {
    console.log('%c[index.js, hostMenuDialog]', 'color: green;', 'Closing app dialog and returning.');
    $(hostMenuDialogOverlay).css('display', 'none');
    hostMenuDialog[0].close();
    hostMenuDialogOverlay.remove();
    isDialogOpen = false;
    Navigation.pop();
  }).appendTo(hostMenuDialog);

  // Show the dialog and push the view, which moves through the entries that show and opens on the first one, whatever
  // was selected the last time
  $(hostMenuDialogOverlay).css('display', 'flex');
  hostMenuDialog[0].showModal();
  isDialogOpen = true;
  Views.HostMenuDialog.entries = hostMenuDialogOptions.map(function(menuOption) {
    return menuOption.id;
  }).concat('closeHostMenu');
  Views.HostMenuDialog.view.index = 0;
  Navigation.push(Views.HostMenuDialog, host.hostname);
  setTimeout(() => Navigation.switch(), 5);
}

// Ask whether to shut down or restart a PC, from its menu in the PC list (hostMenuDialog()): the question opens on
// Cancel and ignores OK for a moment, like the same question of the Stream Menu (menus.js). Restart and Shut down start
// a short session that types the command (startPcPowerSession()).
function pcPowerDialog(host) {
  var overlay = document.getElementById('pcPowerDialogOverlay');
  var dialog = document.getElementById('pcPowerDialog');
  if (!overlay || !dialog || isDialogOpen || isInGame) {
    return;
  }
  $('#pcPowerDialogSubtitle').text(host.hostname);
  // The question closes once: a second click (a double click of a mouse) would pop the view below it, the app list that
  // the first one opened. Returns whether it closed now.
  var closed = false;
  var close = function() {
    if (closed) {
      return false;
    }
    closed = true;
    overlay.style.display = 'none';
    if (dialog.open) {
      dialog.close();
    }
    isDialogOpen = false;
    // Back to the card of the PC, with the focus where the other questions of the menu of a PC leave it (Views.Hosts)
    Navigation.pop();
    return true;
  };
  $('#cancelPcPower').off('click').on('click', function() {
    if (close()) {
      console.log('%c[index.js, pcPowerDialog]', 'color: green;', 'Not shutting down or restarting ' + host.hostname + '.');
    }
  });
  $('#restartPcPower').off('click').on('click', function() {
    if (close()) {
      startPcPowerSession(host, 'restart');
    }
  });
  $('#shutdownPcPower').off('click').on('click', function() {
    if (close()) {
      startPcPowerSession(host, 'shutdown');
    }
  });
  overlay.style.display = 'flex';
  dialog.showModal();
  isDialogOpen = true;
  Views.PcPowerDialog.view.index = 0;
  Navigation.guardAccept(Views.PcPowerDialog);
  Navigation.push(Views.PcPowerDialog, host.hostname);
}

// The app that a PC-list session for 'Shut down or restart the PC' streams (startPcPowerSession()): the app that runs on
// the PC, resumed ({ app, launched: false }), or else the app named Desktop, launched ({ app, launched: true }), which
// Sunshine, Apollo, Vibepollo and Vibeshine list by default (apps.json of each). Never the Permission Denied or the
// Terminate tile of Apollo and Vibepollo. null when there is none, or when the app that runs isn't in the list.
function choosePcPowerApp(appList, currentGame) {
  var apps = Array.isArray(appList) ? appList : [];
  var usable = function(app) {
    return !!app && !isHostPermissionTile(app) && !isHostTerminateTile(app);
  };
  if (currentGame && currentGame != 0) {
    var running = apps.filter(function(app) {
      return String(app.id) === String(currentGame);
    })[0];
    return usable(running) ? { app: running, launched: false } : null;
  }
  var desktop = apps.filter(function(app) {
    return usable(app) && typeof app.title === 'string' && app.title.trim().toLowerCase() === 'desktop';
  })[0];
  return desktop ? { app: desktop, launched: true } : null;
}

// Read which app a PC-list session streams, after a refresh of the server info (choosePcPowerApp())
function pickPcPowerApp(host) {
  return host.refreshServerInfo().then(function() {
    if (!host.currentGame || host.currentGame == 0) {
      return host.getAppList();
    }
    // A running app that the list in the cache lacks: the list is read once more (findHostApp()); a list that can't be
    // read then leaves the cache as it was, and the message about an app that isn't in the list follows. Without a list
    // in the cache, findHostApp() already asked the PC for it, so its failure stands (2.3.3 in testing asked a second
    // time, and said that the PC can't be reached only after both waits).
    return findHostApp(host, host.currentGame).then(function() {
      return host.getAppList();
    }, function(failed) {
      return host._memCachedApplist || Promise.reject(failed);
    });
  }).then(function(appList) {
    return choosePcPowerApp(appList, host.currentGame);
  });
}

// The session of the menu of a PC that prepares its stream (startPcPowerSession()), from the question until startGame()
// read the app from the PC (its launch screen shows then), or null: { host, kind, launchId (of its startGame(), 0 while
// the app is picked) }. Meanwhile the app list of the PC shows and takes OK, whose start of the app under the selection
// (e.g. the second press of a double OK) would replace the shutdown: startGame() ignores it, and Views.Apps opens no app
// menu. RETURN to the PC list ends the session (showHosts()).
var pcPowerSessionStart = null;

// Whether a session of the menu of a PC prepares its stream (pcPowerSessionStart)
function isPcPowerSessionStarting() {
  return pcPowerSessionStart !== null;
}

// The session of the menu of a PC is no longer prepared: with launchId only the session of that start of startGame()
function endPcPowerSessionStart(launchId) {
  if (pcPowerSessionStart !== null && (launchId === undefined || pcPowerSessionStart.launchId === launchId)) {
    pcPowerSessionStart = null;
  }
}

// Shut down or restart a PC from its menu in the PC list: GameStream has no command for it, so the TV opens the PC as
// OK does (its app list), streams the app that runs on it or else its Desktop app, and once the picture of the stream
// shows, types the command as the Stream Menu does (armPcPowerCommand() in menus.js, from 'Connection Established' in
// messages.js). The launch screen names what happens, and RETURN or RED cancel until Enter. The TV ends the stream
// right after Enter, whose end goes to the PC list, quits the app on the PC while the command waits there, and says
// when the PC goes off (endPcPowerCommand() and quitAppForPcPower() in menus.js). Only for a PC that is online and
// paired, and not for one that a command turns off in a moment.
function startPcPowerSession(host, kind) {
  if (isInGame || isHostOpening || !host || !host.paired || host.online !== true) {
    console.warn('%c[index.js, startPcPowerSession]', 'color: green;', 'Warning: Not starting the ' + kind + ' of ' + (host && host.hostname) +
      (isInGame ? ' during a stream.' : isHostOpening ? ' while a PC opens.' : ', since it is not online and paired.'));
    if (host && host.online !== true) {
      snackbarLogLong('Failed to connect to %1$s. Make sure that Sunshine (or another GameStream host) is running on the PC.', host.hostname || t('the PC'));
    }
    return;
  }
  // The command that was sent a moment ago still waits on the PC: a second one would only stream until the PC goes off
  // (refuseStreamBeforePcPowerOff() in menus.js, which says so)
  if (typeof refuseStreamBeforePcPowerOff === 'function' && refuseStreamBeforePcPowerOff(host)) {
    return;
  }
  console.log('%c[index.js, startPcPowerSession]', 'color: green;', 'PC power: ' + kind + ' of ' + host.hostname + ': opening it.');
  var session = { host: host, kind: kind, launchId: 0 };
  pcPowerSessionStart = session;
  var opened = hostChosen(host);
  if (!opened || typeof opened.then !== 'function') {
    endPcPowerSessionStart();
    return;
  }
  opened.then(function() {
    // The app list found that the PC no longer accepts this TV, and said so (showApps()): nothing to stream
    if (!host.paired) {
      console.warn('%c[index.js, startPcPowerSession]', 'color: green;', 'Warning: PC power: ' + kind + ' of ' + host.hostname + ': the PC no longer accepts this TV.');
      endPcPowerSessionStart();
      return;
    }
    return pickPcPowerApp(host).then(function(choice) {
      // Only while the app list of this PC still shows for this session, e.g. not after RETURN to the PC list meanwhile
      if (pcPowerSessionStart !== session || api !== host || !$('#game-grid').is(':visible') || isDialogOpen || isInGame) {
        console.log('%c[index.js, startPcPowerSession]', 'color: green;', 'PC power: ' + kind + ' of ' + host.hostname + ': the app list no longer shows, nothing started.');
        if (pcPowerSessionStart === session) {
          endPcPowerSessionStart();
        }
        return;
      }
      if (!choice) {
        endPcPowerSessionStart();
        // An app runs that the app list doesn't have, even after it was read once more (findHostApp()),
        // or nothing runs and the PC has no Desktop app
        if (host.currentGame && host.currentGame != 0) {
          console.warn('%c[index.js, startPcPowerSession]', 'color: green;', 'Warning: PC power: ' + kind + ' of ' + host.hostname + ': the app that runs is not in the app list.');
          snackbarLogLong('%1$s runs an app that isn\'t in its app list. Quit it first with "Quit app on the PC", then try again.', host.hostname);
        } else {
          console.warn('%c[index.js, startPcPowerSession]', 'color: green;', 'Warning: PC power: ' + kind + ' of ' + host.hostname + ': no Desktop app to stream.');
          snackbarLogLong('%1$s has no Desktop app to stream for this. Stream one of its apps and use the Stream Menu instead.', host.hostname);
        }
        return;
      }
      console.log('%c[index.js, startPcPowerSession]', 'color: green;', 'PC power: ' + kind + ' of ' + host.hostname + ': streaming app ' +
        choice.app.id + ' (' + (choice.launched ? 'launch' : 'resume') + ').');
      // startGame() takes the request synchronously, before its first wait, and gives the session its launch number
      pcPowerOfNextStart = { kind: kind, launchedApp: choice.launched };
      try {
        startGame(host, choice.app.id);
      } finally {
        pcPowerOfNextStart = null;
        // A start that didn't begin (e.g. Moonlight went to the background) prepares nothing
        if (pcPowerSessionStart === session && session.launchId === 0) {
          endPcPowerSessionStart();
        }
      }
    }, function(failed) {
      endPcPowerSessionStart();
      console.error('%c[index.js, startPcPowerSession]', 'color: green;', 'Error: PC power: ' + kind + ' of ' + host.hostname + ': failed to read its apps: ' + failed);
      if (failed === HOST_REFUSED_TV_ERROR) {
        snackbarHostRefusedTv(host);
      } else {
        snackbarLogLong('Failed to connect to %1$s. Make sure that Sunshine (or another GameStream host) is running on the PC.', host.hostname || t('the PC'));
      }
    });
  });
}

// Delete the files that the TV keeps of the given hosts, which were just removed from hosts and _previewApps (Delete PC
// and Delete All PCs): the box art of each of them, and the Smart Hub previews of the apps that no remaining host
// lists (deleteFilesOfDeletedHosts() in utils.js, which builds the paths). Also where the Smart Hub probe of this start
// said no: the files of a start where it said yes may exist. Up to 2.3.4 the files stayed, and on Tizen 5.5 and 6.0 the
// previews stayed readable for every device on the local network.
function deleteBoxArtOfHosts(deletedHosts) {
  var keptAppIds = {};
  Object.keys(_previewApps).forEach(function(uid) {
    ((_previewApps[uid] && _previewApps[uid].apps) || []).forEach(function(app) {
      keptAppIds[String(app.id)] = true;
    });
  });
  deleteFilesOfDeletedHosts(deletedHosts, Object.keys(hosts).map(function(uid) {
    return hosts[uid];
  }), keptAppIds);
}

// Show a confirmation with the Delete Host dialog before removing the host object
function deleteHostDialog(host) {
  // Find the existing overlay and dialog elements
  var deleteHostOverlay = document.querySelector('#deleteHostDialogOverlay');
  var deleteHostDialog = document.querySelector('#deleteHostDialog');

  // Change the dialog title and text elements to include the hostname
  document.getElementById('deleteHostDialogTitle').innerHTML = t('Delete PC');
  document.getElementById('deleteHostDialogText').innerHTML = t('Are you sure you want to delete %1$s?', escapeHTML(host.hostname));

  // Show the dialog and push the view
  deleteHostOverlay.style.display = 'flex';
  deleteHostDialog.showModal();
  isDialogOpen = true;
  pushConfirmationView(Views.DeleteHostDialog);

  // Cancel the operation if the Cancel button is pressed
  $('#cancelDeleteHost').off('click');
  $('#cancelDeleteHost').on('click', function() {
    console.log('%c[index.js, deleteHostDialog]', 'color: green;', 'Closing app dialog and returning.');
    deleteHostOverlay.style.display = 'none';
    deleteHostDialog.close();
    isDialogOpen = false;
    Navigation.pop();
  });

  // Remove the host object if the Continue button is pressed
  // locally remove the hostname/ip from the saved `hosts` array
  // NOTE: this does not make the host forget the pairing to us
  // This means we can re-add the host, and will still be paired
  $('#continueDeleteHost').off('click');
  $('#continueDeleteHost').on('click', function() {
    console.log('%c[index.js, deleteHostDialog]', 'color: green;', 'Removing host, closing app dialog, and returning.');
    // Remove the host container from the grid
    $(document.getElementById('host-container-' + host.serverUid)).remove();
    // Stop background polling for removed host
    endBackgroundPollingOfHost(host);
    // Remove the host from the hosts object
    delete hosts[host.serverUid];
    // Save the updated hosts
    saveHosts();
    // Remove the host from the preview app cache and update Smart Hub Preview
    delete _previewApps[host.serverUid];
    savePreviewApps();
    updatePreviewData();
    // Forget the apps that were hidden for the host
    forgetHiddenApps(host.serverUid);
    // The box art of its app grid that the app still holds goes (releaseAppGridBoxArt()), and so do its files
    forgetAppGridBoxArtOf(host.serverUid);
    deleteBoxArtOfHosts([host]);
    // If host removed, show snackbar message
    snackbarLog('%1$s has been deleted successfully.', host.hostname);
    deleteHostOverlay.style.display = 'none';
    deleteHostDialog.close();
    isDialogOpen = false;
    // Select the first card of the grid, which is shorter now, before the view below marks its selection again:
    // resetting it afterwards left the mark on another card than the selection. The grid takes over, also from the
    // menu icon of the deleted host (HostsMenuHighlight), which is gone.
    Views.Hosts.view.reset();
    Navigation.pop();
    Navigation.change(Views.Hosts);
    Navigation.switch();
  });
}

// Show a confirmation with the Delete Host dialog before removing all hosts objects
function deleteAllHostsDialog() {
  if (Object.keys(hosts).length === 0) {
    // If there are no hosts, show snackbar message
    snackbarLog('No PC is saved.');
    return;
  } else {
    // Find the existing overlay and dialog elements
    var deleteHostOverlay = document.querySelector('#deleteHostDialogOverlay');
    var deleteHostDialog = document.querySelector('#deleteHostDialog');

    // Change the dialog title and text elements
    document.getElementById('deleteHostDialogTitle').innerHTML = t('Delete All PCs');
    document.getElementById('deleteHostDialogText').innerHTML = t('Are you sure you want to delete all saved PCs?');
    
    // Show the dialog and push the view
    deleteHostOverlay.style.display = 'flex';
    deleteHostDialog.showModal();
    isDialogOpen = true;
    pushConfirmationView(Views.DeleteHostDialog);
  
    // Cancel the operation if the Cancel button is pressed
    $('#cancelDeleteHost').off('click');
    $('#cancelDeleteHost').on('click', function() {
      console.log('%c[index.js, deleteAllHostsDialog]', 'color: green;', 'Closing app dialog and returning.');
      deleteHostOverlay.style.display = 'none';
      deleteHostDialog.close();
      isDialogOpen = false;
      Navigation.pop();
      Navigation.switch();
    });
  
    // Remove all existing hosts if the Continue button is pressed
    $('#continueDeleteHost').off('click');
    $('#continueDeleteHost').on('click', function() {
      console.log('%c[index.js, deleteAllHostsDialog]', 'color: green;', 'Removing all hosts, closing app dialog, and returning.');
      // Stop background polling for all hosts before removing them
      stopPollingHosts();
      var deletedHosts = Object.keys(hosts).map(function(uid) {
        return hosts[uid];
      });
      // Iterate through all hosts and remove them
      for (var serverUid in hosts) {
        if (hosts.hasOwnProperty(serverUid)) {
          var host = hosts[serverUid];
          // Remove the host container from the grid
          $(document.getElementById('host-container-' + host.serverUid)).remove();
          // Remove the host from the hosts object
          delete hosts[host.serverUid];
          // Forget the apps that were hidden for the host
          forgetHiddenApps(host.serverUid);
          // Save the updated hosts (empty hosts object)
          saveHosts();
        }
      }
      // The box art of the app grid that the app still holds goes (releaseAppGridBoxArt())
      forgetAppGridBoxArtOf(null);
      // If all hosts removed, show snackbar message
      snackbarLog('All PCs have been deleted.');
      // Clear the preview app cache and update Smart Hub Preview
      _previewApps = {};
      savePreviewApps();
      updatePreviewData();
      // The box art files of every PC go, and every Smart Hub preview of this app
      deleteBoxArtOfHosts(deletedHosts);
      deleteHostOverlay.style.display = 'none';
      deleteHostDialog.close();
      isDialogOpen = false;
      Navigation.pop();
      // Reset the Hosts view navigation index to prevent possible out-of-bounds errors
      Views.Hosts.view.reset();
      Navigation.switch();
    });
  }
}

// Show the Host Details dialog with host information details
function hostDetailsDialog(host) {
  // Create an overlay for the dialog and append it to the body
  var hostDetailsDialogOverlay = $('<div>', {
    id: 'hostDetailsDialogOverlay-' + host.serverUid,
    class: 'dialog-overlay'
  }).appendTo(document.body);

  // Create the dialog element and append it to the overlay
  var hostDetailsDialog = $('<dialog>', {
    id: 'hostDetailsDialog-' + host.serverUid,
    class: 'mdl-dialog'
  }).appendTo(hostDetailsDialogOverlay);

  // The badge of the dialogs, with the PC of its card
  $('<span>', { class: 'dialog-badge', 'aria-hidden': 'true' })
    .html('<svg class="icon"><use xlink:href="#i-pc"/></svg>').appendTo(hostDetailsDialog);

  // Add a dialog title named Host Details
  $('<h3>', {
    id: 'hostDetailsDialogTitle-' + host.serverUid,
    class: 'mdl-dialog__title',
    'data-i18n': 'PC Details',
    text: t('PC Details')
  }).appendTo(hostDetailsDialog);

  // Create a content section inside the dialog
  var hostDetailsDialogContent = $('<div>', {
    class: 'mdl-dialog__content'
  }).appendTo(hostDetailsDialog);

  // The details as rows of a label and a value: the label is the text of its key before the value (e.g. 'Name: ' or
  // 'Nom : '), and a value that the PC never reported shows a dash (before 2.3.5: NULL, 'undefined' for a MAC address that
  // no answer of the PC had, and the ID 0 while no game runs)
  var hostDetailsText = $('<table>', {
    id: 'hostDetailsDialogText-' + host.serverUid,
    class: 'host-details-text'
  }).appendTo(hostDetailsDialogContent);
  var detailValue = function(value) {
    return value === undefined || value === null || value === '' || value === 0 || value === '0' ? '\u2014' : String(value);
  };
  var withPort = function(address) {
    return address && host.externalPort ? address + ':' + host.externalPort : '';
  };
  [
    [t('Name: %1$s'), host.hostname],
    // The state itself decides, not its text: unknown until the PC answered for the first time since the start of the app
    // (loadHTTPCertsCb())
    [t('State: %1$s'), host.online === true ? t('ONLINE') : (host.online === false ? t('OFFLINE') : t('Unknown'))],
    [t('Active Address: %1$s'), withPort(host.address)],
    [t('UUID: %1$s'), host.serverUid],
    [t('Local Address: %1$s'), withPort(host.localAddress)],
    [t('MAC Address: %1$s'), host.macAddress],
    [t('Pair State: %1$s'), host.paired ? t('PAIRED') : t('UNPAIRED')],
    [t('Running Game ID: %1$s'), host.currentGame],
    [t('HTTP Port: %1$s'), host.httpPort],
    [t('HTTPS Port: %1$s'), host.httpsPort]
  ].forEach(function(detail) {
    // The text of the key with its value left out (%1$s): the template itself, as t() returns it without values
    var template = detail[0];
    var at = template.indexOf('%1$s');
    $('<tr>')
      .append($('<th>', { scope: 'row', text: template.slice(0, at).trim() }))
      .append($('<td>', { text: detailValue(detail[1]) + template.slice(at + 4) }))
      .appendTo(hostDetailsText);
  });

  // Create the actions section inside the dialog
  var hostDetailsDialogActions = $('<div>', {
    class: 'mdl-dialog__actions'
  }).appendTo(hostDetailsDialog);

  // Create and set up the Close button
  var closeHostDetailsDialog = $('<button>', {
    type: 'button',
    id: 'closeHostDetails',
    class: 'mdl-button mdl-js-button mdl-button--raised mdl-button--colored',
    'data-i18n': 'Close',
    text: t('Close')
  });

  // Close the dialog if the Close button is pressed
  closeHostDetailsDialog.off('click');
  closeHostDetailsDialog.click(function() {
    console.log('%c[index.js, hostDetailsDialog]', 'color: green;', 'Closing app dialog and returning.');
    $(hostDetailsDialogOverlay).css('display', 'none');
    hostDetailsDialog[0].close();
    hostDetailsDialogOverlay.remove();
    isDialogOpen = false;
    Navigation.pop();
  }).appendTo(hostDetailsDialogActions);

  // Show the dialog and push the view
  $(hostDetailsDialogOverlay).css('display', 'flex');
  hostDetailsDialog[0].showModal();
  isDialogOpen = true;
  // The second press of a double OK on View Details doesn't close the details at once (navigation.js)
  Navigation.guardAccept(Views.HostDetailsDialog);
  Navigation.push(Views.HostDetailsDialog);
  setTimeout(() => Navigation.switch(), 5);
}

// Show the Moonlight Plus Support dialog, whose QR code leads to the guide of Moonlight Plus (docs/GUIDE.md)
function appSupportDialog() {
  // Find the existing overlay and dialog elements
  var appSupportDialogOverlay = document.querySelector('#appSupportDialogOverlay');
  var appSupportDialog = document.querySelector('#appSupportDialog');

  // Show the dialog and push the view
  appSupportDialogOverlay.style.display = 'flex';
  appSupportDialog.showModal();
  isDialogOpen = true;
  Navigation.push(Views.MoonlightSupportDialog);

  // Close the dialog if the Close button is pressed
  $('#closeAppSupport').off('click');
  $('#closeAppSupport').on('click', function() {
    console.log('%c[index.js, appSupportDialog]', 'color: green;', 'Closing app dialog and returning.');
    appSupportDialogOverlay.style.display = 'none';
    appSupportDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    Navigation.switch();
  });
}

// Handle layout elements when displaying the Settings view
function showSettingsMode() {
  if (typeof setUiView === 'function') {
    setUiView('settings');
  }
  console.log('%c[index.js, showSettingsMode]', 'color: green;', 'Entering "Show Settings" mode.');
  $('#header-title').attr('data-i18n', 'Settings').html(t('Settings'));
  $('#header-logo').show();
  $('#main-header').show();
  $('#appMenuHint').hide();
  $('#goBackBtn').show();
  $('#restoreDefaultsBtn').show();
  $('#main-content').children().not('#listener, #loadingSpinner, #wasmSpinner').show();
  $('#host-grid').hide();
  $('#game-grid').hide();
  $('.nav-menu-parent').hide();
  $('#updateAppBtn').hide();
  $('#rescanNetworkBtn').hide();
  $('#settingsBtn').hide();
  $('#supportBtn').hide();
  $('#quitRunningAppBtn').hide();
  $('#connection-warnings').css('display', 'none');
  $('#performance-stats').css('display', 'none');
  $('#main-content').removeClass('fullscreen');
  $('#listener').removeClass('fullscreen');

  stopPollingHosts();
  Navigation.start();
  Controller.startWatching();
  // Register showSettingsMode to re-run every time the language changes
  if (window.i18n && typeof window.i18n.onRefresh === 'function') {
    window.i18n.onRefresh(showSettingsMode);
  }
}

// Show the Settings list, right away: the settings are loaded at startup, so there is nothing to wait for
function showSettings() {
  // Stop navigation while the views change
  Navigation.stop();

  // Hide the other views and show the main header of the settings
  $('#main-header').children().hide();
  $('#host-grid, #game-grid').hide();
  $('#wasmSpinner').hide();
  $('#main-header').children().show();

  // Show the settings list section
  $('#settings-list').removeClass('hide-container');
  $('#settings-list').css('display', 'flex');
  $('#settings-list').show();

  // Navigate to the Settings view
  Navigation.push(Views.Settings);
  showSettingsMode();
}

// Reset the current settings view by clearing the selection and hiding the right pane
function resetSettingsView() {
  // Hide all settings options from the right pane
  document.querySelectorAll('.settings-options').forEach(function(settingsOption) {
    settingsOption.style.display = 'none';
  });

  // Remove the 'selected' class from all settings categories
  document.querySelectorAll('.settings-category').forEach(function(settingsCategory) {
    settingsCategory.classList.remove('selected');
  });

  // Remove the section name from the header
  document.body.removeAttribute('data-section');
  $('#header-section').removeAttr('data-i18n').text('');
}

// Navigate to the provided settings view by pushing the target view and set the focus to the setting
function navigateSettingsView(view) {
  Navigation.pop();
  Navigation.push(view);
  setTimeout(() => Navigation.switch(), 250);
}

// Handle category selection, display appropriate options, and navigate to the provided settings pane
function handleSettingsView(category) {
  // Reset the current settings view before navigating to the next settings view
  resetSettingsView();

  // Show appropriate settings options in the target pane based on the selected settings category
  const targetPaneOptions = document.getElementById(category);
  const selectedCategory = document.querySelector(`.settings-category[data-category="${category}"]`);

  // Show the target pane options if the target pane exists
  if (targetPaneOptions) {
    // Show the pane view
    targetPaneOptions.style.display = 'block';
  } else {
    // Otherwise, exit early
    return;
  }

  // Add the 'selected' class to the clicked settings category
  if (selectedCategory) {
    // Mark the category as selected
    selectedCategory.classList.add('selected');
    // Name the section in the header (in its colour), with its locale key for a change of the language
    const sectionLabel = selectedCategory.querySelector('label');
    document.body.setAttribute('data-section', category);
    $('#header-section').attr('data-i18n', sectionLabel.getAttribute('data-i18n')).text(sectionLabel.textContent.trim());
  } else {
    // Otherwise, exit early
    return;
  }

  // The tiles take the focus (tabindex="-1" in index.html), also from a click of the mouse, and a focused tile has the
  // white look of the tile that the keys select in the list (style.css): the tile of the open section keeps only the
  // look of the open section (.selected). Views.Settings.leave() blurs the tile that the keys selected, which after a
  // click can be another one, and after a click the rows of the section take the focus only with the next key.
  const focusedTile = document.activeElement;
  if (focusedTile && focusedTile.classList && focusedTile.classList.contains('settings-category')) {
    focusedTile.blur();
  }

  // Navigate to the corresponding settings view
  switch (category) {
    case 'basicSettings': // Navigate to the BasicSettings view
      navigateSettingsView(Views.BasicSettings);
      break;
    case 'interfaceSettings': // Navigate to the InterfaceSettings view (General)
      navigateSettingsView(Views.InterfaceSettings);
      break;
    case 'inputSettings': // Navigate to the InputSettings view
      navigateSettingsView(Views.InputSettings);
      break;
    case 'audioSettings': // Navigate to the AudioSettings view
      navigateSettingsView(Views.AudioSettings);
      break;
    case 'videoSettings': // Navigate to the VideoSettings view
      navigateSettingsView(Views.VideoSettings);
      break;
    case 'advancedSettings': // Navigate to the AdvancedSettings view
      navigateSettingsView(Views.AdvancedSettings);
      break;
    case 'aboutSettings': // Navigate to the AboutSettings view
      // Refresh the system information, whose network connection type may have changed since the start of the app
      loadSystemInfo();
      navigateSettingsView(Views.AboutSettings);
      break;
    default:
      break;
  }
}

// Show the Navigation Guide dialog
function navigationGuideDialog() {
  // Find the existing overlay and dialog elements
  var navGuideDialogOverlay = document.querySelector('#navGuideDialogOverlay');
  var navGuideDialog = document.querySelector('#navGuideDialog');

  // Show the dialog and push the view
  navGuideDialogOverlay.style.display = 'flex';
  navGuideDialog.showModal();
  isDialogOpen = true;
  Navigation.push(Views.NavigationGuideDialog);

  // Close the dialog if the Close button is pressed
  $('#closeNavGuide').off('click');
  $('#closeNavGuide').on('click', function() {
    console.log('%c[index.js, navigationGuideDialog]', 'color: green;', 'Closing app dialog and returning.');
    navGuideDialogOverlay.style.display = 'none';
    navGuideDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    Navigation.switch();
  });
}

// Check whether a repository constant still holds its placeholder, i.e. the app was not built with the Dockerfile. The
// pattern must not spell out the placeholders: the build replaces every occurrence of them in this file, which turned
// the former comparison with the placeholder into a comparison with the injected value, so that every build checked
// the upstream repository for updates.
function isRepoPlaceholder(value) {
  return /^__REPO_[A-Z]+__$/.test(value);
}

// Fetch the latest version and release notes from GitHub API
function fetchLatestRelease() {
  // Check if the REPO_OWNER and REPO_NAME are set to placeholders and apply fallback values (an app that was not built
  // with the Dockerfile, which requires them for release and development builds)
  const repoOwner = isRepoPlaceholder(REPO_OWNER) ? 'brightcraft' : REPO_OWNER;
  const repoName = isRepoPlaceholder(REPO_NAME) ? 'moonlight-tizen' : REPO_NAME;

  // GitHub API endpoint to get the latest released version
  const apiUrl = `https://api.github.com/repos/${repoOwner}/${repoName}/releases/latest`;

  // Fetch the latest release data from the GitHub API
  return fetch(apiUrl).then(response => {
    if (!response.ok) {
      throw new Error('Network response failed: ' + response.statusText);
    }
    // Parse JSON response
    return response.json();
  }).then(data => {
    // Get the latest version and release notes from the released update
    let latestVersion = data.tag_name.startsWith('v') ? data.tag_name.slice(1) : data.tag_name;
    const releaseNotes = extractReleaseNotes(data.body) || t('• No relevant changes found.');
    return { latestVersion, releaseNotes };
  });
}

// Split a version into its numbers: the numeric x.y.z part as [x, y, z], and the number at the end of a suffix after
// it, e.g. 2 for '1.19.0-beta.2' or 1 for '1.19.0.1' (null without a suffix or when the suffix doesn't end in a
// number). Returns null for a missing or malformed version that doesn't start with x.y.z, e.g. '1.19' or 'latest'.
function parseAppVersion(version) {
  if (typeof version !== 'string') {
    return null;
  }
  // The suffix is a list of letters and digits, each after a separator (-, +, . or _)
  const match = /^v?(\d+)\.(\d+)\.(\d+)((?:[-+._][0-9A-Za-z]+)*)$/.exec(version.trim());
  if (!match) {
    return null;
  }
  const suffixNumber = /(\d+)$/.exec(match[4]);
  return {
    parts: [Number(match[1]), Number(match[2]), Number(match[3])],
    suffixNumber: suffixNumber ? Number(suffixNumber[1]) : null
  };
}

// Compare the current version with the latest version to determine if an update is available. The numeric x.y.z part
// decides first, so that a release of this fork such as 1.19.100 (tag v1.19.100) is announced to an installed 1.19.0.
// With the same x.y.z, the numbers at the end of the suffixes decide when both versions have one (1.19.0-beta.1 before
// 1.19.0-beta.2). A suffix on the same x.y.z alone is no update: the earlier releases of this fork had tags such as
// v1.19.0-<suffix>.2 for a build that installs as 1.19.0, since the app version on the TV is always a plain x.y.z
// (res/config.xml).
function checkVersionUpdate(currentVersion, latestVersion) {
  const current = parseAppVersion(currentVersion);
  const latest = parseAppVersion(latestVersion);
  // Return false if either version is missing or malformed, so that the app never announces an update it can't prove
  if (!current || !latest) {
    return false;
  }

  // Compare the major, minor and patch numbers in turn
  for (let i = 0; i < 3; i++) {
    if (latest.parts[i] !== current.parts[i]) {
      // A higher number in the latest version is an update, a lower one is none
      return latest.parts[i] > current.parts[i];
    }
  }
  // With the same x.y.z, only a higher suffix number of the latest version is an update, and only when both have one
  if (latest.suffixNumber !== null && current.suffixNumber !== null) {
    return latest.suffixNumber > current.suffixNumber;
  }
  return false;
}

// The update dialog has no scroll bar and is 30 % of the screen wide, so it shows the release notes up to about this
// many rows of text, counting RELEASE_NOTES_ROW_CHARS characters as one row, and points to the release page for the rest
const RELEASE_NOTES_MAX_ROWS = 20;
const RELEASE_NOTES_ROW_CHARS = 45;

// Turn the inline Markdown of a release note line into plain text: images are dropped, links keep their text, and bold,
// italic and inline code lose their marks. The content of inline code and characters escaped with a backslash are set
// aside first and put back at the end, so that their marks stay as they are.
function releaseNoteMarkdownToText(text) {
  const keptTexts = [];
  const keep = (value) => {
    keptTexts.push(value);
    return '' + (keptTexts.length - 1) + '';
  };
  return text
    .replace(/`([^`]*)`/g, (match, code) => keep(code))
    .replace(/\\([\\`*_{}[\]()#+\-.!>|])/g, (match, character) => keep(character))
    // Images, also the badges inside links
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    // Links keep their text, autolinks their address
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
    // HTML tags, e.g. <br> or <details>
    .replace(/<\/?[A-Za-z][^>]*>/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?=[^*\w]|$)/g, '$1$2')
    .replace(/(^|[^_\w])_([^_\s][^_]*?)_(?=[^_\w]|$)/g, '$1$2')
    .replace(/(\d+)/g, (match, index) => keptTexts[Number(index)])
    .replace(/\s+/g, ' ')
    .trim();
}

// Extract the "What's Changed" section of a release and turn its Markdown into plain text lines for the update dialog,
// joined with <br> and escaped as HTML. The section ends at the "**Full Changelog**" line of upstream releases, at the
// "- **Commit**:" line that the release workflow of this fork adds after the notes (release-development.yml), or at
// the next heading of level 1 or 2. Returns null without a "What's Changed" section.
// - headings become a line of their own without a trailing period
// - bullets become '•', nested bullets an indented '–', numbered items keep their number
// - quotes lose their marks, and GitHub alert markers ('> [!NOTE]') and rules ('---') are dropped
// - other lines get a trailing period if they end without punctuation
// - notes longer than RELEASE_NOTES_MAX_ROWS rows end with a pointer to the release page
function extractReleaseNotes(releaseNotes) {
  const lines = String(releaseNotes || '').split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+What's Changed:?\s*$/i.test(line.trim()));
  // Return null if release notes section is not found or does not match expected format
  if (start < 0) {
    return null;
  }

  const output = [];
  let rows = 0;
  let truncated = false;
  for (let i = start + 1; i < lines.length; i++) {
    const rawLine = lines[i].replace(/\t/g, '    ');
    let line = rawLine.trim();
    if (/^\*\*Full Changelog\*\*/i.test(line) || /^[-*+]\s+\*\*Commit\*\*:/i.test(line) || /^#{1,2}\s/.test(line)) {
      break;
    }
    // Quotes and GitHub alerts keep their text without the marks
    line = line.replace(/^(>\s?)+/, '').trim();
    if (line === '' || /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i.test(line) || /^([-*_])(\s*\1){2,}$/.test(line)) {
      continue;
    }
    // Remove contributor attribution and PR references
    line = line.replace(/\s+by\s+@[^]+$/i, '');

    let prefix = '';
    let isHeading = false;
    let match;
    const indent = rawLine.length - rawLine.replace(/^\s+/, '').length;
    const nestingPrefix = indent >= 2 ? '    ' : '';
    if ((match = /^#{3,6}\s+(.*?)\s*#*$/.exec(line))) {
      isHeading = true;
      line = match[1];
    } else if ((match = /^[-*+]\s+(.*)$/.exec(line))) {
      prefix = nestingPrefix + (nestingPrefix ? '– ' : '• ');
      line = match[1];
    } else if ((match = /^(\d+)[.)]\s+(.*)$/.exec(line))) {
      prefix = nestingPrefix + match[1] + '. ';
      line = match[2];
    }

    let text = releaseNoteMarkdownToText(line);
    if (text === '') {
      continue;
    }
    // Add trailing period if missing
    if (!isHeading && !/[.:!?]$/.test(text)) {
      text += '.';
    }
    text = prefix + text;

    // Keep the dialog on the screen: stop before the line that would exceed the rows, but show at least one line
    const lineRows = Math.max(1, Math.ceil(text.length / RELEASE_NOTES_ROW_CHARS));
    if (output.length > 0 && rows + lineRows > RELEASE_NOTES_MAX_ROWS) {
      truncated = true;
      break;
    }
    rows += lineRows;
    output.push(escapeHTML(text));
  }

  if (output.length === 0) {
    return null;
  }
  if (truncated) {
    output.push(escapeHTML(t('… More changes are listed on the release page on GitHub.')));
  }
  return output.join('<br>');
}

// Format the update timestamp into a readable string as "dd/mm/yyyy hh:mm"
function formatUpdateTimestamp(ms) {
  var date = new Date(ms);
  var day = date.getDate().toString().padStart(2, '0');
  var month = (date.getMonth() + 1).toString().padStart(2, '0');
  var year = date.getFullYear();
  var hour = date.getHours().toString().padStart(2, '0');
  var minute = date.getMinutes().toString().padStart(2, '0');
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

// Show the Update App button when a new update is found
function updateAppButton(latestVersion) {
  // Prevent adding duplicate buttons if one already exists
  if ($('#updateAppBtn').length > 0) {
    console.log('%c[index.js, updateAppButton]', 'color: green;', 'Update App button already exists. Skipping duplicate creation!');
    return;
  }

  // Create the button dynamically
  var updateAppBtn = $('<button>', {
    type: 'button',
    id: 'updateAppBtn',
    class: 'mdl-button mdl-js-button mdl-button--raised mdl-button--colored',
    // Named like its text, in the language of the app, also after a change of the language (refreshUI() in i18n.js)
    'aria-label': t('New update v%1$s', latestVersion),
    'data-i18n-aria-label': 'New update v%1$s',
    'data-param': latestVersion
  });
  // Create the badge icon dynamically
  var updateAppBtnBadge = $('<div>', {
    class: 'navigation-button-icons mdl-badge mdl-badge--overlap',
    'data-badge': '1',
    html: '<svg class="icon" aria-hidden="true"><use xlink:href="#i-download"/></svg>'
  });
  // Create the button text dynamically
  var updateAppBtnText = $('<span>', {
    id: 'updateAppBtnText',
    'data-i18n': 'New update v%1$s',
    'data-param': latestVersion,
    text: t('New update v%1$s', latestVersion)
  });
  // Create the button tooltip dynamically
  var updateAppBtnTooltip = $('<div>', {
    id: 'updateAppBtnTooltip',
    class: 'mdl-tooltip',
    'for': 'updateAppBtn',
    'data-i18n': 'Check what\'s new',
    text: t('Check what\'s new')
  });
  // Create the layout spacer dynamically
  var extraLayoutSpacer = $('<div>', {
    class: 'mdl-layout-spacer'
  });
  // Append elements inside the button
  updateAppBtn.append(updateAppBtnBadge, updateAppBtnText);
  // The button becomes the first one of the header of the hosts (Views.HostsNav in navigation.js), which moves the others
  // one place on: keep the selection on the button that has it, since OK otherwise pressed the button before the marked
  // one (e.g. Rescan network instead of Settings)
  var selectedHeaderButton = Views.HostsNav.view.current();
  // Insert elements after the existing layout spacer
  $('.mdl-layout-spacer').after(updateAppBtn, updateAppBtnTooltip, extraLayoutSpacer);
  selectHostsNavButton(selectedHeaderButton);
  // Upgrade newly added elements for MDL styling
  componentHandler.upgradeElement(updateAppBtn[0]);
  componentHandler.upgradeElement(updateAppBtnTooltip[0]);
  componentHandler.upgradeDom();
  // Smoothly fade-in the button after inserting
  setTimeout(() => {
    updateAppBtn.css({
      opacity: 1,
      transform: 'translateY(0)'
    });
  }, 1200);
  // Attach the click event listener to the Update App button
  updateAppBtn.off('click');
  updateAppBtn.on('click', function() {
    console.log('%c[index.js, updateAppButton]', 'color: green;', 'Checking for new update release notes...');
    // Fetch the latest release data from the GitHub API
    fetchLatestRelease().then(({ latestVersion, releaseNotes }) => {
      setTimeout(() => {
        // Check if a new version update is available
        if (checkVersionUpdate(appInfo.version, latestVersion)) {
          // Show the Update Moonlight dialog with new version and release notes to inform user to update the app
          offerAppUpdate(latestVersion, releaseNotes);
        }
      }, 500);
    }).catch(error => {
      console.error('%c[index.js, updateAppButton]', 'color: green;', 'Error: Failed to fetch the release data!', error);
      snackbarLogLong('Unable to check update release notes at this time. Please try again later!');
    });
  });
}

// Show the Update Moonlight dialog
function updateAppDialog(latestVersion, releaseNotes) {
  // Find the existing overlay and dialog elements
  var updateAppDialogOverlay = $('#updateAppDialogOverlay');
  var updateAppDialog = $('#updateAppDialog');

  // The dialog opens once, also after a second OK on Check for updates or on the update button: showModal() of an open
  // dialog throws on older browsers, and a second view of it would swallow the keys after Close
  if (updateAppDialog[0].open) {
    return;
  }

  // Update the dialog text dynamically
  $('#updateAppDialogText').html(
	t('Version %1$s is now available! Update manually to enjoy new features and improvements.<br><br>', latestVersion) + 
	t('<strong>What\'s Changed:</strong><br>%1$s', releaseNotes)
  );

  // Set up the Close button
  $('#closeUpdateApp').off('click').on('click', function() {
    console.log('%c[index.js, updateAppDialog]', 'color: green;', 'Closing app dialog and returning.');
    updateAppDialogOverlay.css('display', 'none');
    updateAppDialog[0].close();
    isDialogOpen = false;
    Navigation.pop();
    Navigation.switch();
  });

  // Show the dialog and push the view
  updateAppDialogOverlay.css('display', 'flex');
  updateAppDialog[0].showModal();
  isDialogOpen = true;
  Navigation.push(Views.UpdateMoonlightDialog);
}

// Tell the user about a newer version once the answer of GitHub is there. The answer can take seconds, and the user may
// have moved on: over a stream the dialog would cover the game and take its keys, and over another dialog it would stack
// up, so the Update Moonlight dialog only opens while neither shows. Over another dialog a message names the version
// instead, during a stream nothing shows, and the update button of the hosts header opens the dialog later.
function offerAppUpdate(latestVersion, releaseNotes) {
  if (isInGame) {
    console.log('%c[index.js, offerAppUpdate]', 'color: green;', 'Not showing the update dialog of version ' + latestVersion + ' during a stream.');
  } else if (document.querySelector('#updateAppDialog').open) {
    console.log('%c[index.js, offerAppUpdate]', 'color: green;', 'The update dialog shows already.');
  } else if (isDialogOpen || isDialogShown()) {
    snackbarLogLong('Version %1$s is now available! Check out the latest features & improvements.', latestVersion);
  } else {
    // Show the Update Moonlight dialog with new version and release notes to inform user to update the app
    updateAppDialog(latestVersion, releaseNotes);
  }
}

// Whether a check for updates that the Check for Updates button started is on its way, initial value is false
var isAppUpdateCheckRunning = false;

// Check for updates when the Check for Updates button is pressed. One check runs at a time: a second press while the
// first one waits for its answer (e.g. a double OK) neither asks GitHub again nor shows its messages a second time.
function checkForAppUpdates() {
  if (isAppUpdateCheckRunning) {
    return;
  }
  isAppUpdateCheckRunning = true;
  console.log('%c[index.js, checkForAppUpdates]', 'color: green;', 'Checking for new application updates...');
  snackbarLog('Checking for available Moonlight updates...');
  // Fetch the latest release data from the GitHub API
  fetchLatestRelease().then(({ latestVersion, releaseNotes }) => {
    setTimeout(() => {
      isAppUpdateCheckRunning = false;
      // Check if a new version update is available
      if (checkVersionUpdate(appInfo.version, latestVersion)) {
        offerAppUpdate(latestVersion, releaseNotes);
        // Create and display the Update App button so they can access it later if they close the dialog
        updateAppButton(latestVersion);
      } else {
        // Otherwise, show a snackbar message to inform the user that the app is already up to date
        snackbarLogLong('Your app is already up to date! You\'re on the latest version.');
      }
    }, 1500);
  }).catch(error => {
    isAppUpdateCheckRunning = false;
    console.error('%c[index.js, checkForAppUpdates]', 'color: green;', 'Error: Failed to fetch the release data!', error);
    snackbarLogLong('Unable to check for updates right now. Please try again later!');
  });
}

// Show the notice of a newer version only on the first start that sees it, and never during a stream, where it would
// cover the game (e.g. after a start from a Smart Hub tile). A notice that a stream left out isn't counted as shown, so
// a later start shows it. The Update button in the header of the hosts stays as the hint until the app is updated.
function showUpdateNoticeOnce(latestVersion) {
  getData(UPDATE_NOTICE_VERSION, function(result) {
    if (result[UPDATE_NOTICE_VERSION] === latestVersion) {
      console.log('%c[index.js, showUpdateNoticeOnce]', 'color: green;', 'The notice of version ' + latestVersion + ' was shown at an earlier start.');
      return;
    }
    if (isInGame) {
      console.log('%c[index.js, showUpdateNoticeOnce]', 'color: green;', 'Not showing the notice of version ' + latestVersion + ' during a stream.');
      return;
    }
    snackbarLogLong('Version %1$s is now available! Check out the latest features & improvements.', latestVersion);
    storeData(UPDATE_NOTICE_VERSION, latestVersion, null);
  });
}

// How long the automatic check for updates waits before it asks GitHub once more after a failed check of this start
// (e.g. the Wi-Fi of the TV was not up yet 10 seconds after the start), in ms
var UPDATE_RETRY_DELAY_MS = 5 * 60 * 1000;

// Whether the time of the last automatic check for updates makes a check due: none stored, more than UPDATE_INTERVAL
// ago, or a time after now, which a wrong clock of the TV stored (it blocked the check until the clock passed it)
function isUpdateCheckDue(lastChecked, currentTime) {
  return typeof lastChecked !== 'number' || !isFinite(lastChecked) || lastChecked > currentTime ||
    currentTime - lastChecked > UPDATE_INTERVAL;
}

// Automatically perform a scheduled app update check at startup if the interval condition is met and notify the user.
// Only a check that GitHub answered counts as done: a failed one stores no time, so the next start checks again, and
// this start asks once more after UPDATE_RETRY_DELAY_MS (isRetry), unless a stream runs then.
function checkForAppUpdatesAtStartup(isRetry) {
  // Fetch the current timestamp and stored version info
  getData(UPDATE_TIMESTAMP, function(tResult) {
    var lastChecked = tResult[UPDATE_TIMESTAMP];
    var currentTime = Date.now();
    // Log the last auto-check timestamp if it exists
    if (lastChecked) {
      console.log('%c[index.js, checkForAppUpdatesAtStartup]', 'color: green;', `Last auto-check performed: ${formatUpdateTimestamp(lastChecked)}`);
    }
    // Check if enough time has passed since the last update check
    if (isUpdateCheckDue(lastChecked, currentTime)) {
      console.log('%c[index.js, checkForAppUpdatesAtStartup]', 'color: green;', 'Performing auto-check for new application updates...');
      // Fetch the latest release data from the GitHub API
      fetchLatestRelease().then(({ latestVersion }) => {
        setTimeout(() => {
          // Check if a new version update is available
          if (checkVersionUpdate(appInfo.version, latestVersion)) {
            // Tell the user about the new version, once
            showUpdateNoticeOnce(latestVersion);
            // Create and display the Update App button with tooltip and additional layout spacer
            updateAppButton(latestVersion);
          }
        }, 100);
        // Save the fetched version as the last known update version, and the time of this check, which succeeded
        storeData(UPDATE_VERSION, latestVersion);
        var checkedTime = Date.now();
        storeData(UPDATE_TIMESTAMP, checkedTime);
        console.log('%c[index.js, checkForAppUpdatesAtStartup]', 'color: green;', `New auto-check timestamp stored: ${formatUpdateTimestamp(checkedTime)}`);
      }).catch(error => {
        // Only logged: the user didn't ask for this check and can't do anything about it (e.g. no internet). No time
        // is stored, so the next start checks again, and Check for Updates in the settings says why it fails.
        console.error('%c[index.js, checkForAppUpdatesAtStartup]', 'color: green;', 'Error: Failed to fetch the release data!', error);
        if (!isRetry) {
          console.log('%c[index.js, checkForAppUpdatesAtStartup]', 'color: green;', 'Checking for updates once more in ' + Math.round(UPDATE_RETRY_DELAY_MS / 60000) + ' minutes.');
          setTimeout(function() {
            if (isInGame) {
              console.log('%c[index.js, checkForAppUpdatesAtStartup]', 'color: green;', 'Not checking for updates again during a stream; the next start checks.');
              return;
            }
            checkForAppUpdatesAtStartup(true);
          }, UPDATE_RETRY_DELAY_MS);
        }
      });
    } else {
      var timeLeft = UPDATE_INTERVAL - (currentTime - lastChecked);
      var hoursLeft = Math.floor(timeLeft / (1000 * 60 * 60));
      var minutesLeft = Math.floor((timeLeft % (1000 * 60 * 60)) / (1000 * 60));
      console.log(
        '%c[index.js, checkForAppUpdatesAtStartup]', 'color: green;', 
        'Auto-update check skipped as the last one was within the past 24 hours. ' + 
        `Next auto-check will occur in ${hoursLeft} hour${hoursLeft !== 1 ? 's' : ''} and ${minutesLeft} minute${minutesLeft !== 1 ? 's' : ''}.`
      );
      // Still show the Update App button if a newer version was previously cached
      getData(UPDATE_VERSION, function(vResult) {
        var cachedVersion = vResult[UPDATE_VERSION];
        // Check if the cached version is newer than the current app version
        if (cachedVersion !== undefined && checkVersionUpdate(appInfo.version, cachedVersion)) {
          setTimeout(() => {
            // Tell the user about the cached version, unless an earlier start did
            showUpdateNoticeOnce(cachedVersion);
            // Create and display the cached Update App button with tooltip and additional layout spacer
            updateAppButton(cachedVersion);
          }, 100);
        }
      });
    }
  });
}

// Show a confirmation with the Restore Defaults dialog before restoring the default settings
function restoreDefaultsDialog() {
  // Find the existing overlay and dialog elements
  var restoreDefaultsDialogOverlay = document.querySelector('#restoreDefaultsDialogOverlay');
  var restoreDefaultsDialog = document.querySelector('#restoreDefaultsDialog');

  // Show the dialog and push the view
  restoreDefaultsDialogOverlay.style.display = 'flex';
  restoreDefaultsDialog.showModal();
  isDialogOpen = true;
  pushConfirmationView(Views.RestoreDefaultsDialog);

  // Cancel the operation if the Cancel button is pressed
  $('#cancelRestoreDefaults').off('click');
  $('#cancelRestoreDefaults').on('click', function() {
    console.log('%c[index.js, restoreDefaultsDialog]', 'color: green;', 'Closing app dialog and returning.');
    restoreDefaultsDialogOverlay.style.display = 'none';
    restoreDefaultsDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    Navigation.switch();
  });

  // Restore all default settings if the Continue button is pressed
  $('#continueRestoreDefaults').off('click');
  $('#continueRestoreDefaults').on('click', function() {
    console.log('%c[index.js, restoreDefaultsDialog]', 'color: green;', 'Restoring default settings, closing app dialog, and returning.');
    // Reset any settings to their default state and save the updated values
    restoreDefaultsSettingsValues();
    // If the settings have been reset to default, show snackbar message
    snackbarLog('Settings have been restored to their default values.');
    restoreDefaultsDialogOverlay.style.display = 'none';
    restoreDefaultsDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    Navigation.switch();
    // Show the required Restart Moonlight dialog and push the view, right away: it came 2 seconds later, over whatever
    // the user had opened meanwhile. It ignores an OK right after it opened (navigation.js), the second press of a
    // double OK on Continue, which would restart the app before the question was read.
    Navigation.guardAccept(Views.RestartMoonlightDialog);
    requiredRestartAppDialog();
  });
}

// Show the Warning dialog
// Name the two buttons of the warning dialog: Close and Continue, which every dialog but the optimal settings uses, or
// Cancel and Apply there (optimalSettingsDialog()). The locale key goes into data-i18n as well, so that a translation
// pass while the dialog is open keeps the names.
function setWarningButtonLabels(isOptimalSettings) {
  if (isOptimalSettings) {
    $('#closeWarning').attr('data-i18n', 'Cancel').text(t('Cancel'));
    $('#continueWarning').attr('data-i18n', 'Apply').text(t('Apply'));
  } else {
    $('#closeWarning').attr('data-i18n', 'Close').text(t('Close'));
    $('#continueWarning').attr('data-i18n', 'Continue').text(t('Continue'));
  }
}

function warningDialog(title, message) {
  // After a failure of the streaming engine its warning stays until its Close button restarts the app
  // (onNativeModuleFailure()): a warning that comes later would replace its text and take the restart off the button
  if (isNativeModuleFailureShown) {
    console.warn('%c[index.js, warningDialog]', 'color: green;', 'Warning: Not showing "' + title + '" over the warning of the streaming engine failure.');
    return;
  }
  // Find the existing overlay and dialog elements
  var warningDialogOverlay = document.querySelector('#warningDialogOverlay');
  var warningDialog = document.querySelector('#warningDialog');
  setWarningButtonLabels(false);

  // Change the dialog title and text element with a custom warning message, without the optimal settings tiles
  document.getElementById('warningDialogTitle').innerHTML = t(title);
  document.getElementById('warningDialogText').innerHTML = t(message);
  warningDialog.classList.remove('is-optimal');

  // Ensure the continueWarning button is hidden for standard warnings
  $('#continueWarning').hide();
  // Add single-button class for CSS styling when only Close button is visible
  warningDialog.classList.add('single-button');

  // Show the dialog and push the view, which opens on Close, its only button. A warning that comes while the dialog is
  // open (e.g. after a second OK on a disabled switch) replaces its text: showModal() of an open dialog throws on older
  // browsers, and the view stays there once (Navigation.push()).
  warningDialogOverlay.style.display = 'flex';
  if (!warningDialog.open) {
    warningDialog.showModal();
  }
  isDialogOpen = true;
  Views.WarningDialog.view.index = 0;
  Navigation.push(Views.WarningDialog);

  // Cancel the operation if the Close button is pressed
  $('#closeWarning').off('click');
  $('#closeWarning').on('click', function() {
    console.log('%c[index.js, warningDialog]', 'color: green;', 'Closing app dialog and returning.');
    warningDialogOverlay.style.display = 'none';
    warningDialog.close();
    isDialogOpen = false;
    warningDialog.classList.remove('single-button');
    Navigation.pop();
    Navigation.switch();
  });
}

// Show a WoL warning dialog for randomized (locally administered) MAC addresses
function wakeOnLanWarningDialog(host) {
  var warningDialogOverlay = document.querySelector('#warningDialogOverlay');
  var warningDialog = document.querySelector('#warningDialog');

  // Set the title and message, without the value tiles of the optimal settings
  warningDialog.classList.remove('is-optimal');
  setWarningButtonLabels(false);
  document.getElementById('warningDialogTitle').innerHTML = t('Wake-on-LAN Warning');
  document.getElementById('warningDialogText').innerHTML = t(
    'The MAC address of %1$s (%2$s) appears to be randomly generated.', escapeHTML(host.hostname), escapeHTML(host.macAddress)) + '<br><br>' +
    t('The operating system may be using a random MAC address instead of the physical network card address.') + ' ' +
    t('Wake-on-LAN may be unable to wake up the PC since the MAC address does not match the one from the network card.');

  // Dynamically swap buttons: show "Continue" and change "Close" to act as Cancel
  $('#continueWarning').show();
  // Remove single-button class since both buttons are now visible
  warningDialog.classList.remove('single-button');

  // Show the dialog and push the view, which opens on Continue, with both buttons already shown so that the mark goes
  // where the focus goes
  warningDialogOverlay.style.display = 'flex';
  warningDialog.showModal();
  isDialogOpen = true;
  Views.WarningDialog.view.index = 0;
  Navigation.push(Views.WarningDialog);

  // Cancel — close dialog without sending WoL (using Close button)
  $('#closeWarning').off('click');
  $('#closeWarning').on('click', function() {
    console.log('%c[index.js, wakeOnLanWarningDialog]', 'color: green;', 'Closing WoL warning dialog and returning.');
    warningDialogOverlay.style.display = 'none';
    warningDialog.close();
    isDialogOpen = false;
    // Restore the default state for future non-WoL warnings
    $('#continueWarning').hide();
    Navigation.pop();
    Navigation.switch();
  });

  // Continue — send WoL despite randomized MAC
  $('#continueWarning').off('click');
  $('#continueWarning').on('click', function() {
    console.log('%c[index.js, wakeOnLanWarningDialog]', 'color: green;', 'User accepted WoL warning. Sending WoL to ' + host.hostname);
    warningDialogOverlay.style.display = 'none';
    warningDialog.close();
    isDialogOpen = false;
    // Restore the default state for future non-WoL warnings
    $('#continueWarning').hide();
    Navigation.pop();
    Navigation.switch();
    // Proceed with sending the WoL packet
    setTimeout(() => autoWolDialog(host, function() {}, function() {}), 100);
  });
}

// Handle an abort of the WASM module or a crash of one of its threads (see common.js), which otherwise leaves the
// stream frozen without any message. The module can't be trusted afterwards, since a dead thread may still hold a
// lock, so nothing here calls into it: the stream view is torn down on the JS side only, and Moonlight restarts once
// the dialog is closed. Only the first failure is handled, because a crash can cascade into more.
var isNativeModuleFailed = false;
// Whether the warning of that failure shows, which stays until its Close button restarts the app, initial value is false
var isNativeModuleFailureShown = false;
function onNativeModuleFailure(details) {
  if (isNativeModuleFailed) {
    return;
  }
  isNativeModuleFailed = true;
  // What the TV supports of WebAssembly, for a module that failed before moduleDidLoad() logged it, e.g. one that the
  // browser of the TV couldn't start (logged once per start, see tv_profile.js)
  logWebAssemblyFeatures();
  console.error('%c[index.js, onNativeModuleFailure]', 'color: green;', 'Error: The streaming engine failed: ' + details);

  try {
    if (isInGame) {
      isInGame = false;
      wasmSessionStarted = false;
      streamLaunchId++;
      Rumble.stopAll();
      setTvScreenSaver(true);
      stopAudioScheduler();
      $('#connection-warnings, #performance-stats').css('display', 'none');
      $('#listener').removeClass('fullscreen');
      $('#loadingSpinner').css('display', 'none');
      $('body').css('backgroundColor', '');
      $('#wasm_module').css('display', 'none');
      // Let the remote and gamepads operate the dialog, which the stream view had paused
      Navigation.start();
      Controller.startWatching();
    }
  } catch (error) {
    console.error('%c[index.js, onNativeModuleFailure]', 'color: green;', 'Error: Failed to leave the stream view: ' + error);
  }

  warningDialog('Streaming engine error', 'A part of the streaming engine stopped unexpectedly. Moonlight will restart now; you can resume the game afterwards.');
  isNativeModuleFailureShown = true;
  // Restart once the dialog is closed, after its own close handler
  $('#closeWarning').on('click', function() {
    restartApplication();
  });
}

// Restart the application
function restartApplication() {
  var restartApplication = window.location;
  restartApplication.reload(true);
}

// Show the Restart Moonlight dialog
function restartAppDialog() {
  // Find the existing overlay and dialog elements
  var restartAppDialogOverlay = document.querySelector('#restartAppDialogOverlay');
  var restartAppDialog = document.querySelector('#restartAppDialog');

  // Change the dialog text element to confirm whether the user wants to restart the application
  document.getElementById('restartAppDialogText').innerHTML = t('Are you sure you want to restart Moonlight?');

  // Show the dialog and push the view
  restartAppDialogOverlay.style.display = 'flex';
  restartAppDialog.showModal();
  isDialogOpen = true;
  // Opens on Cancel, so that an OK pressed by mistake doesn't restart the app
  pushConfirmationView(Views.RestartMoonlightDialog);

  // Cancel the operation if the Cancel button is pressed
  $('#cancelRestartApp').off('click');
  $('#cancelRestartApp').on('click', function() {
    console.log('%c[index.js, restartAppDialog]', 'color: green;', 'Closing app dialog and returning.');
    restartAppDialogOverlay.style.display = 'none';
    restartAppDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    Navigation.switch();
  });

  // Restart the application if the Restart button is pressed
  $('#continueRestartApp').off('click');
  $('#continueRestartApp').on('click', function() {
    console.log('%c[index.js, restartAppDialog]', 'color: green;', 'Closing app dialog, restarting application, and returning.');
    restartAppDialogOverlay.style.display = 'none';
    restartAppDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    restartApplication();
  });
}

// Show the required Restart Moonlight dialog
function requiredRestartAppDialog() {
  // Find the existing overlay and dialog elements
  var restartAppDialogOverlay = document.querySelector('#restartAppDialogOverlay');
  var restartAppDialog = document.querySelector('#restartAppDialog');

  // Change the dialog text element to inform the user that a restart is required
  document.getElementById('restartAppDialogText').innerHTML = t('In order for your changes to take effect, a restart of the application is required.<br><br>Would you like to proceed with the restart?');

  // Show the dialog and push the view, on Restart: the question follows Restore Defaults, whose changes need the restart,
  // and it ignores OK for a moment after it opened (restoreDefaultsDialog()). The view keeps the button of its last use
  // (the Restart button of About opens it on Cancel), so the index is set here.
  restartAppDialogOverlay.style.display = 'flex';
  restartAppDialog.showModal();
  isDialogOpen = true;
  Views.RestartMoonlightDialog.view.index = 0;
  Navigation.push(Views.RestartMoonlightDialog);

  // Cancel the operation if the Cancel button is pressed
  $('#cancelRestartApp').off('click');
  $('#cancelRestartApp').on('click', function() {
    console.log('%c[index.js, restartAppDialog]', 'color: green;', 'Closing app dialog and returning.');
    restartAppDialogOverlay.style.display = 'none';
    restartAppDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    Navigation.switch();
  });

  // Restart the application if the Restart button is pressed
  $('#continueRestartApp').off('click');
  $('#continueRestartApp').on('click', function() {
    console.log('%c[index.js, restartAppDialog]', 'color: green;', 'Closing app dialog, restarting application, and returning.');
    restartAppDialogOverlay.style.display = 'none';
    restartAppDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    restartApplication();
  });
}

// Exit the application
function exitApplication() {
  var exitApplication = tizen.application.getCurrentApplication();
  exitApplication.exit();
}

// Show the Exit Moonlight dialog
function exitAppDialog() {
  // Find the existing overlay and dialog elements
  var exitAppOverlay = document.querySelector('#exitAppDialogOverlay');
  var exitAppDialog = document.querySelector('#exitAppDialog');

  // Show the dialog and push the view
  exitAppOverlay.style.display = 'flex';
  exitAppDialog.showModal();
  isDialogOpen = true;
  // Opens on Cancel: RETURN opens it from the PC list, so a RETURN pressed once too often, then OK, doesn't exit
  pushConfirmationView(Views.ExitMoonlightDialog);

  // Cancel the operation if the Cancel button is pressed
  $('#cancelExitApp').off('click');
  $('#cancelExitApp').on('click', function() {
    console.log('%c[index.js, exitAppDialog]', 'color: green;', 'Closing app dialog and returning');
    exitAppOverlay.style.display = 'none';
    exitAppDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    Navigation.change(Views.Hosts);
  });

  // Exit the application if the Exit button is pressed
  $('#continueExitApp').off('click');
  $('#continueExitApp').on('click', function() {
    console.log('%c[index.js, exitAppDialog]', 'color: green;', 'Closing app dialog, exiting application, and returning to Smart Hub.');
    exitAppOverlay.style.display = 'none';
    exitAppDialog.close();
    isDialogOpen = false;
    Navigation.pop();
    exitApplication();
  });
}

// Puts the CSS style for current app on the app that's currently running
// and puts the CSS style for non-current app on the apps that aren't running
// this requires a hot-off-the-host `api`, and the appId we're going to stylize
// the function was made like this so that we can remove duplicated code, but
// not do N*N stylization of the box art, or make the code not flow very well
function stylizeBoxArts(freshApi, appsList) {
  // Check each app in the list and apply CSS styling based on whether it's currently running or not
  appsList.forEach(function(app) {
    var appBox = document.querySelector('#game-container-' + app.id);
    if (!appBox) {
      console.warn('%c[index.js, stylizeBoxArts]', 'color: green;', 'Warning: No box art found for appId: ' + app.id);
      return;
    }
    // If the game is currently running, then apply CSS stylization and the Running badge (menus.js)
    if (freshApi.currentGame === app.id) {
      setAppTileBadge(appBox, 'running', true);
      appBox.title = app.title + t(' (Running)');
    } else {
      setAppTileBadge(appBox, 'running', false);
      appBox.title = app.title;
    }
  });
  // The button that quits the running app goes with the mark of its tile
  if (document.body && document.body.getAttribute('data-view') === 'apps') {
    updateQuitRunningAppButton(freshApi);
  }
}

// Show the button 'Quit app on the PC' in the header of the app list only while an app runs on the host, instead of a
// button that only says that no app runs. Its place in the header row (Views.AppsNav in navigation.js) goes with it.
function updateQuitRunningAppButton(host) {
  const isAppRunning = !!(host && host.currentGame && host.currentGame != 0);
  // A button that goes away while it has the selection (e.g. after it quit the app) hands it to the back button, the
  // only one left in the header row. unmark() also closes its tooltip, which would otherwise stay on the screen, and a
  // stale mark would show a second selection once the button shows again.
  if (!isAppRunning && $('#quitRunningAppBtn').hasClass('hovered')) {
    unmark('quitRunningAppBtn');
    mark('goBackBtn');
    focusElement('goBackBtn');
  }
  $('#quitRunningAppBtn').toggle(isAppRunning);
  if (!isAppRunning && typeof Views !== 'undefined' && Views.AppsNav.view.index > 0) {
    Views.AppsNav.view.index = 0;
  }
}

// The order of the setting 'Sort the list of apps' that the settings show (APP_SORT_ORDERS in menus.js)
function getAppSortOrder() {
  return parseAppSortOrder($('#selectSortAppsList').attr('data-value'));
}

// The apps of a host in the order of its app grid, as a new list: its favorites first, then the order of the setting
// 'Sort the list of apps' (orderAppList() in menus.js). appList is in the order of the host.
function orderHostApps(serverUid, appList) {
  return orderAppList(appList, getAppSortOrder(), loadFavoriteApps(serverUid), loadRecentApps(serverUid));
}

// The apps of the Smart Hub tiles of a host from its app list (in the order of the host), in the order of the setting
// 'Sort the list of apps'. Each one keeps its place in the list of the host (hostIndex), so that the order can change
// later (reorderPreviewApps()), and the image of the earlier tiles. The favorites come first when the tiles are made
// (updatePreviewData()), so that they can change without a new app list.
function buildPreviewApps(serverUid, appList) {
  var oldApps = (_previewApps[serverUid] && _previewApps[serverUid].apps) || [];
  var previewApps = appList.map(function(app, index) {
    var oldApp = oldApps.find(function(a) {
      return a.id === app.id;
    });
    var newApp = {
      id: app.id, title: app.title, hostIndex: index
    };
    if (oldApp) {
      if (oldApp.imageUri) {
        newApp.imageUri = oldApp.imageUri;
      }
      if (oldApp.txtPath) {
        newApp.txtPath = oldApp.txtPath;
      }
    }
    return newApp;
  });
  return orderAppList(previewApps, getAppSortOrder(), [], loadRecentApps(serverUid));
}

// Order the apps of every Smart Hub section again for the setting 'Sort the list of apps', starting from the order of
// the host (the apps of an earlier version, without hostIndex, start from the order they have)
function reorderPreviewApps() {
  Object.keys(_previewApps).forEach(function(serverUid) {
    var entry = _previewApps[serverUid];
    if (!entry || !entry.apps) {
      return;
    }
    var hostOrder = entry.apps.map(function(app, index) {
      return { app: app, place: typeof app.hostIndex === 'number' ? app.hostIndex : index };
    }).sort(function(a, b) {
      return a.place - b.place;
    }).map(function(item) {
      return item.app;
    });
    entry.apps = orderAppList(hostOrder, getAppSortOrder(), [], loadRecentApps(serverUid));
  });
}

// Handle layout elements when displaying the Apps view
function showAppsMode() {
  if (typeof setUiView === 'function') {
    setUiView('apps');
  }
  console.log('%c[index.js, showAppsMode]', 'color: green;', 'Entering "Show Apps" mode.');
  // Make sure the screensaver works again in the menus, even if the stream ended in an unusual way
  setTvScreenSaver(true);
  $('#header-title').attr('data-i18n', 'Apps').html(t('Apps'));
  $('#header-logo').show();
  $('#main-header').show();
  $('#goBackBtn').show();
  updateQuitRunningAppButton(api);
  // Tell how to open the menu of an app (menus.js), only while there is an app to open it on (not over the illustration
  // of an empty list or of one that couldn't be read)
  $('#appMenuHint').toggle($('#game-grid .game-container').length > 0);
  $('#main-content').children().not('#listener, #loadingSpinner, #wasmSpinner').show();
  $('#host-grid').hide();
  $('#settings-list').hide();
  $('.nav-menu-parent').hide();
  $('#updateAppBtn').hide();
  $('#rescanNetworkBtn').hide();
  $('#settingsBtn').hide();
  $('#supportBtn').hide();
  $('#restoreDefaultsBtn').hide();
  $('#connection-warnings').css('display', 'none');
  $('#performance-stats').css('display', 'none');
  $('#main-content').removeClass('fullscreen');
  $('#listener').removeClass('fullscreen');
  $('#loadingSpinner').css('display', 'none');
  $('body').css('backgroundColor', '');
  $('#wasm_module').css('display', 'none');

  isInGame = false;
  // We want to eventually poll on the app screen, but we can't now because
  // it slows down box art loading and we don't update the UI live anyway.
  stopPollingHosts();
  Navigation.start();
  // Resume the gamepad polling of the UI that was paused during the streaming session
  Controller.startWatching();
}

// Show the Apps grid
// options.refusalSaid: the caller said already that the PC no longer accepts this TV (stopGame()), so a list that fails
// for that reason doesn't say it once more
function showApps(host, options) {
  return new Promise((resolve, reject) => {
    // Safety checking should happen before attempting to show the app list
    if (!host || !host.paired) {
      console.error('%c[index.js, showApps]', 'color: green;', 'Error: Unable to initialize the host properly! Host object: ', host);
      reject('Unable to initialize the host properly');
      return;
    } else {
      console.log('%c[index.js, showApps]', 'color: green;', 'Current host object: \n', host, '\n' + host.toString()); // Logging both object (for console) and toString-ed object (for text logs)
    }

    // Stop navigation before showing the loading screen
    Navigation.stop();
    // A scan of the network that runs is stopped, and the request of the app list waits a moment for the TV to drop
    // its requests (SCAN_ABORT_PAUSE_MS); otherwise it starts right away
    var abortedScan = typeof window.abortSubnetScan === 'function' && window.abortSubnetScan() === true;

    // Hide the main header before showing a loading screen
    $('#main-header').children().hide();
    $('#host-grid, #settings-list').hide();

    // Show a spinner while the app list loads
    if (typeof setUiView === 'function') {
      setUiView('loading');
    }
    $('#wasmSpinner').css('display', 'inline-block');
    $('#wasmSpinnerLogo').hide();
    $('#wasmSpinnerMessage').text(t('Loading Apps...'));

    // Remove all game container elements from the game grid and from any other div elements
    $('#game-grid').empty();
    $('div.game-container').remove();
    // The box art of another host goes; that of this host that can show again stays for the tiles of the new grid, and
    // the rest goes (releaseBoxArtUrl() in utils.js)
    releaseAppGridBoxArt(appGridBoxArt.serverUid === host.serverUid ? function(url) {
      return !isReusableBoxArt(url);
    } : null);
    appGridBoxArt.serverUid = host.serverUid;
    // The box art downloads of an earlier build of the grid that still wait are dropped (NvHTTP.getBoxArt() in utils.js)
    var gridGeneration = ++appGridGeneration;
    var isBoxArtStale = function() {
      return gridGeneration !== appGridGeneration;
    };

    // The spinner shows while the app list loads, which a list in the cache of the host does at once
    setTimeout(() => {
      host.getAppList().then(function(appList) {
        // Hide the spinner after the host has successfully retrieved the app list
        $('#wasmSpinner').hide();

        // Show the main header after the loading screen is complete
        $('#main-header').children().show();

        // Show the game grid section
        $('#game-grid').show();

        if (appList.length == 0) {
          console.warn('%c[index.js, showApps]', 'Warning: Your app list is empty. Please add some apps to your list!');
          var emptyAppListImg = new Image();
          emptyAppListImg.src = 'static/res/applist_empty.svg';
          $('#game-grid').html(emptyAppListImg);
          // Every app left the list, and its box art with it; the top of the screen says what to do (showApp() in launcher.js)
          releaseAppGridBoxArt(null);
          // Navigate to the Apps view
          showAppsMode();
          resolve();
          return;
        }

        // The box art of the apps that the host no longer lists goes (by the whole list, so hidden apps keep theirs)
        var listedIds = {};
        appList.forEach(function(app) {
          listedIds[app.id] = true;
        });
        releaseAppGridBoxArt(function(url, appId) {
          return !listedIds[appId];
        });
        // The favorites first, then the order of the setting 'Sort the list of apps'
        const sortedAppList = orderHostApps(host.serverUid, appList);
        const favoriteApps = loadFavoriteApps(host.serverUid);
        // The app menu tells the apps of this host apart with them (findAppEntry() in menus.js)
        appGridApps = { serverUid: host.serverUid, apps: sortedAppList };

        if (_isSmartHubSupported) {
          _previewApps[host.serverUid] = {
            hostname: host.hostname,
            address: host.address,
            apps: buildPreviewApps(host.serverUid, appList)
          };
        }

        // Pause background polling during box art downloads to prevent
        // the polling /serverinfo request from being queued behind 40+
        // concurrent image downloads, which would cause a 5-second timeout
        // and trigger cancelRequest, killing all in-flight downloads.
        endBackgroundPollingOfHost(host);

        var boxArtPromises = [];
        // The box art of each app loads once the grid shows, one app per task (see loadNextBoxArt below)
        var boxArtJobs = [];
        var reportedObjectUrlFallback = false;

        // Reset preview promises for this showApps invocation
        window.previewPromises = [];

        // The address of the TV and the path of the documents directory for the Smart Hub tiles, asked once per grid
        // instead of once per app: each is a synchronous call into the TV
        var previewLocation = null;
        var getPreviewLocation = function() {
          if (!previewLocation) {
            // Resolve real TV IP because Smart Hub might block 127.0.0.1
            var tvIp = '127.0.0.1';
            try {
              if (typeof webapis !== 'undefined' && webapis.network) {
                tvIp = webapis.network.getIp();
              }
            } catch(e) {
              console.log('%c[index.js, showApps]', 'color: green;', 'Failed to get TV IP: ', e);
            }
            var documentsPath = '/opt/usr/home/owner/content/Documents';
            try {
              documentsPath = tizen.filesystem.toURI('documents').replace('file://', '');
            } catch(err) {
              // The usual path of the documents directory stays
            }
            previewLocation = { tvIp: tvIp, documentsPath: documentsPath };
          }
          return previewLocation;
        };

        // Leave out the apps that the user hid with the app menu, unless they show after 'Show hidden apps' (menus.js)
        var hiddenApps = loadHiddenApps(host.serverUid);
        var gridApps = selectGridApps(sortedAppList, hiddenApps, showHiddenAppsHost === host.serverUid, host.currentGame);
        appGridHiddenCount = sortedAppList.filter(function(app) {
          return isAppHidden(hiddenApps, app);
        }).length;

        gridApps.forEach(function(gridApp) {
          var app = gridApp.app;
          // Double clicking the button will cause multiple box arts to appear.
          // To mitigate this, we ensure that we don't add a duplicate box art.
          // This isn't perfect: there's lots of RTTs before the logic prevents anything.
          if ($('#game-container-' + app.id).length === 0) {
            // Create the game container with the appropriate attributes for the game card
            var gameContainer = $('<div>', {
              id: 'game-container-' + app.id,
              class: 'game-container mdl-card mdl-shadow--4dp',
              role: 'link',
              tabindex: 0,
              'aria-label': app.title,
              'data-app-id': app.id
            });
            // Dim a hidden app that shows after 'Show hidden apps'
            if (gridApp.hidden) {
              setAppTileBadge(gameContainer[0], 'hidden', true);
            }
            // Mark a favorite with a star
            if (isAppListed(favoriteApps, app, sortedAppList)) {
              setAppTileBadge(gameContainer[0], 'favorite', true);
            }

            // Create the game cell to serve as a holder for the game box
            var gameCell = $('<div>', {
              id: 'game-' + app.id,
              class: 'mdl-card__title mdl-card--expand'
            });

            // Create the game title wrapper to hold the game title text
            var gameTitle = $('<div>', {
              class: 'game-title mdl-card__title-text'
            });

            // Create the game text placeholder that will contain the game name
            var gameText = $('<span>', {
              class: 'game-text',
              text: app.title
            });

            // Append the game text to the game title wrapper
            gameTitle.append(gameText);

            // Handle animation state based on game title text length
            if (app.title.length <= 20) {
              // For game title text of 20 characters or less, disable scrolling text animation
              gameText.addClass('disable-animation');
            } else {
              // For game title text longer than 20 characters, enable scrolling text animation
              gameText.removeClass('disable-animation');
            }

            // Append the game title to the game cell
            gameCell.append(gameTitle);

            // Append the game cell to the game container
            gameContainer.append(gameCell);

            // Attach the click event listener to the game container
            gameContainer.off('click');
            gameContainer.on('click', function() {
              // Ignore a click within 600 ms of the click on the host card that opened this list, and a second start
              // within 2 seconds of the last one (see lastAppTileClickAt)
              var now = performance.now();
              if (now - lastHostClickAt < 600 || now - lastAppTileClickAt < 2000) {
                return;
              }
              lastAppTileClickAt = now;
              // Start the game when the Click key is pressed
              startGame(host, app.id);
            });

            // Append the game container to the game grid
            $('#game-grid').append(gameContainer);
          }
          // Load box art
          var boxArtPlaceholderImg = new Image();
          var appEntry = (_isSmartHubSupported && _previewApps[host.serverUid]) ? _previewApps[host.serverUid].apps.find(function(a) {
            return a.id === app.id; 
          }) : null;
          // Point the Smart Hub Preview entry of the app at its preview, for the box art behind url
          var pointPreviewAt = function(url) {
            // The url is an object URL of the box art (or a data URL where object URLs are missing)
            if (_isSmartHubSupported && _previewApps[host.serverUid] && appEntry) {
              var previewPlace = getPreviewLocation();

              // Use deterministic filename so the local HTTP server route stays stable
              var filename = SMART_HUB_PREVIEW_FILE_PREFIX + app.id + '.jpg';
              var cacheBuster = '?v=' + Date.now();

              // Determine local path from the url if it's a file URI
              if (url.startsWith('file://')) {
                var localPngPath = url.replace('file://', '');
                appEntry.txtPath = localPngPath;
              } else {
                appEntry.txtPath = previewPlace.documentsPath + '/' + filename;
              }
              appEntry.imageUri = 'http://' + previewPlace.tvIp + ':' + SMART_HUB_PREVIEW_PORT + '/' + filename + cacheBuster;
            }
          };
          // The box art that an earlier grid of this host showed shows again at once, set in the task that builds the grid
          // (no read of its file, no copy of its Blob, no new URL); onerror below, set in the same task, still sees an
          // image that refuses the object URL
          var reusedUrl = appGridBoxArt.urls[app.id];
          boxArtPlaceholderImg.onload = e => boxArtPlaceholderImg.classList.add('fade-in');
          if (reusedUrl) {
            boxArtPlaceholderImg.src = reusedUrl;
          }
          var boxArtPromise = new Promise(function(resolveBoxArt) {
            boxArtJobs.push(function() {
              // Nothing more loads for a grid that was built again or once a stream starts (its downloads were dropped)
              if (isBoxArtStale() || isInGame === true) {
                resolveBoxArt();
                return;
              }
              // Box art that shows again only gets its Smart Hub Preview, whose file may be missing, e.g. when the grid
              // that read the box art was built again before the preview was made (NvHTTP.queueBoxArtPreview() in utils.js)
              if (reusedUrl) {
                pointPreviewAt(reusedUrl);
                // (its Blob is gone once Refresh apps freed the URL meanwhile)
                var reusedBlob = boxArtBlob(reusedUrl);
                if (_isSmartHubSupported && appEntry && reusedBlob && typeof host.queueBoxArtPreview === 'function') {
                  host.queueBoxArtPreview(app.id, reusedBlob, isBoxArtStale);
                }
                resolveBoxArt();
                return;
              }
              host.getBoxArt(app.id, _isSmartHubSupported, isBoxArtStale).then(function(resolvedPromise) {
                // The image of a grid that was built again is gone, and so is the use of its box art
                if (isBoxArtStale()) {
                  if (typeof releaseBoxArtUrl === 'function') {
                    releaseBoxArtUrl(resolvedPromise);
                  }
                  resolveBoxArt();
                  return;
                }
                // Kept for the next grid of this host (isReusableBoxArt())
                rememberAppGridBoxArt(app.id, resolvedPromise);
                boxArtPlaceholderImg.src = resolvedPromise;
                pointPreviewAt(resolvedPromise);
                resolveBoxArt();
              }, function(failedPromise) {
                // A download that was dropped (the grid was built again, or a stream starts) is no error
                if (failedPromise !== BOX_ART_DOWNLOAD_DROPPED) {
                  console.error('%c[index.js, showApps]', 'color: green;', 'Error: Failed to retrieve box art for app ID: ' + app.id + '. Returned value was: ' + failedPromise + '. Host object: ', host, '\n' + host.toString()); // Logging both object (for console) and toString-ed object (for text logs)
                  boxArtPlaceholderImg.src = 'static/res/placeholder_error.svg';
                }
                resolveBoxArt();
              });
            });
          });

          // An image that refuses the object URL of the box art gets a data URL of it instead, once (boxArtDataUrl() in
          // utils.js), so that a TV without object URLs for images still shows the box art
          boxArtPlaceholderImg.onerror = function() {
            var failedUrl = boxArtPlaceholderImg.getAttribute('src') || '';
            if (typeof boxArtDataUrl !== 'function' || !/^blob:/.test(failedUrl) || boxArtPlaceholderImg.triedDataUrl) {
              return;
            }
            boxArtPlaceholderImg.triedDataUrl = true;
            if (!reportedObjectUrlFallback) {
              reportedObjectUrlFallback = true;
              console.warn('%c[index.js, showApps]', 'color: green;', 'Warning: An image could not show the object URL of its box art, trying a data URL of it instead.');
            }
            boxArtDataUrl(failedUrl).then(function(dataUrl) {
              if (dataUrl && boxArtPlaceholderImg.getAttribute('src') === failedUrl) {
                boxArtPlaceholderImg.src = dataUrl;
              }
            });
          };
          $(gameContainer).append(boxArtPlaceholderImg);
          boxArtPromises.push(boxArtPromise);
        });

        // Check all game containers for the current running app and apply CSS styling accordingly
        stylizeBoxArts(host, gridApps.map(function(gridApp) {
          return gridApp.app;
        }));

        var settledPromises = boxArtPromises.map(function(p) {
          return p.catch(function(e) {
            console.error('%c[index.js, showApps]', 'color: green;', 'Error: Box art promise rejected with error: ', e);
            return e;
          });
        });

        var appToSelect = (host.currentGame != 0) ? host.currentGame : localStorage.getItem('lastOpenedApp_' + host.serverUid);
        if (appToSelect && typeof Views !== 'undefined' && Views.Apps && Views.Apps.view) {
          var children = Views.Apps.view.func();
          for (var i = 0; i < children.length; i++) {
            if (children[i].id === 'game-container-' + appToSelect) {
              Views.Apps.view.index = i;
              break;
            }
          }
        }
        // Keep the selection on a tile, e.g. when the app that was selected is hidden now
        if (typeof Views !== 'undefined' && Views.Apps && Views.Apps.view && Views.Apps.view.index >= Views.Apps.view.func().length) {
          Views.Apps.view.index = Math.max(0, Views.Apps.view.func().length - 1);
        }

        // Navigate to the Apps view
        showAppsMode();
        resolve();

        // The box art loads one app at a time, each in a task of its own, once the grid shows: reading the cached box art
        // of every app (a synchronous call into the TV each) in the task that built the grid held up the grid, and the
        // key presses waited behind all of them, then ran at once
        var loadNextBoxArt = function() {
          var job = boxArtJobs.shift();
          if (job) {
            job();
            setTimeout(loadNextBoxArt, 0);
          }
        };
        setTimeout(loadNextBoxArt, 0);

        Promise.all(settledPromises).then(function() {
          // Resume background polling now that all box art downloads are complete, but not during a stream or its start
          // (showStreamMode() stopped it, and the app list after the stream resumes it), where its first request went out
          // between the launch request and the start of the stream, nor for a grid that was built again, whose own build
          // resumes it
          if (isInGame !== true && !isBoxArtStale()) {
            beginBackgroundPollingOfHost(host);
          }

          // Wait for all Smart Hub Preview JPEGs to finish encoding and saving to disk
          // before sending the updated data to the background service.
          var previewsDone = window.previewPromises || [];
          Promise.all(previewsDone).then(function() {
            savePreviewApps();
            updatePreviewData();
          });
        });
      }, function(failedAppList) {
        // Hide the spinner if the host has failed to retrieve the app list
        $('#wasmSpinner').hide();

        // Show the main header after the loading screen is complete
        $('#main-header').children().show();

        console.error('%c[index.js, showApps]', 'color: green;', 'Error: Failed to get app list from ' + host.hostname + '. Host object: ', host, '\n' + host.toString()); // Logging both object (for console) and toString-ed object (for text logs)
        // The PC answered the request of the list with the pinned key that it no longer accepts this TV, which marked it
        // as not paired (getAppListWithCacheFlush() in utils.js): the top of the screen says that the list couldn't be
        // read, and this says why, unless the caller said it already. Its card is drawn again at once (as by
        // refreshHostApps()), so that back on the PC list it shows Unpaired before the next check of the PC, and OK pairs
        // it again.
        if (failedAppList === HOST_REFUSED_TV_ERROR) {
          updateHostStatusIndicator(host);
          if (!(options && options.refusalSaid)) {
            snackbarHostRefusedTv(host);
          }
        }
        var errorAppListImg = new Image();
        errorAppListImg.src = 'static/res/applist_error.svg';
        $('#game-grid').html(errorAppListImg);

        // Navigate to the Apps view
        showAppsMode();
        // The illustration of the failed list gets the selection, so that the top of the screen says why no apps show
        // (showApp() in launcher.js): the callers give the selection to the grid only once a list showed. Not under a
        // dialog, whose close hands the selection back to the view below.
        if (!isDialogOpen && (Navigation.isCurrent(Views.Apps) || Navigation.isCurrent(Views.AppsNav))) {
          Navigation.switch();
          Navigation.change(Views.Apps);
        }
        reject(failedAppList);
      });
    }, abortedScan ? SCAN_ABORT_PAUSE_MS : 0);
  });
}

// Show a confirmation with the Quit App dialog before stopping the running app
function quitAppDialog() {
  if (!api.paired) {
    // A check while the app list showed found that the PC no longer accepts this TV (markRefusedByHost() of utils.js):
    // the quit can't be sent, so this says so at once, as OK on an app does, instead of after the question
    snackbarHostRefusedTv(api);
    return;
  }
  if (api.currentGame === 0) {
    // If no app is running, show snackbar message
    snackbarLog('No app is currently running.');
    return;
  } else {
    var host = api;
    // The visit of the app list at the press: the question waits for the list when the cache lacks the running app
    // (findHostApp()), and meanwhile the user may have left the app list, which the question then no longer fits. A
    // press while the list didn't show with the keys (null) asks as before.
    var pressVisit = appListVisitOf(host);
    var ask = function(currentGame) {
      if (pressVisit !== null && !isAppListVisitShown(host, pressVisit)) {
        console.log('%c[index.js, quitAppDialog]', 'color: green;', 'Not asking to quit the running app of ' + host.hostname + ', since the app list no longer shows.');
        return;
      }
      // Find the existing overlay and dialog elements
      var quitAppOverlay = document.querySelector('#quitAppDialogOverlay');
      var quitAppDialog = document.querySelector('#quitAppDialog');

      // The running app by its title, or by the PC when the list of the PC doesn't have it (or can't be read)
      document.getElementById('quitAppDialogText').innerHTML = currentGame ?
        t('Are you sure you want to quit %1$s? All unsaved data will be lost.', escapeHTML(currentGame.title)) :
        t('Are you sure you want to quit the app that is running on %1$s? All unsaved data will be lost.', escapeHTML(host.hostname));
      
      // Show the dialog and push the view
      quitAppOverlay.style.display = 'flex';
      quitAppDialog.showModal();
      isDialogOpen = true;
      pushConfirmationView(Views.QuitAppDialog);

      // Cancel the operation if the Cancel button is pressed
      $('#cancelQuitApp').off('click');
      $('#cancelQuitApp').on('click', function() {
        console.log('%c[index.js, quitAppDialog]', 'color: green;', 'Closing app dialog and returning.');
        quitAppOverlay.style.display = 'none';
        quitAppDialog.close();
        isDialogOpen = false;
        Navigation.pop();
        Navigation.switch();
      });

      // Quit the running app if the Continue button is pressed
      $('#continueQuitApp').off('click');
      $('#continueQuitApp').on('click', function() {
        console.log('%c[index.js, quitAppDialog]', 'color: green;', 'Quitting game, closing app dialog, and returning.');
        quitAppOverlay.style.display = 'none';
        quitAppDialog.close();
        isDialogOpen = false;
        Navigation.pop();
        // With the visit of the press: no list built once more after the quit when the user left the list meanwhile
        stopGame(host, function() {
          // After stopping the game, set the focus again, on the back button when the quit button is gone
          setTimeout(() => Navigation.switch(), 3000);
        }, pressVisit);
      });
    };
    findHostApp(host, host.currentGame).then(ask, function(failed) {
      console.error('%c[index.js, quitAppDialog]', 'color: green;', 'Error: Failed to read the app list of ' + host.hostname + ': ' + failed);
      // The list read once more found that the PC no longer accepts this TV, which marked it as not paired
      // (getAppListWithCacheFlush() in utils.js): the quit can't be sent, so this says so instead of the question
      if (failed === HOST_REFUSED_TV_ERROR) {
        updateHostStatusIndicator(host);
        snackbarHostRefusedTv(host);
        return;
      }
      // The quit doesn't need the list: ask by the name of the PC
      ask(null);
    });
  }
}

// Whether the app list of host shows with nothing over it, e.g. still once a request that a question waited for ended
function isAppListShownFor(host) {
  return api === host && isInGame !== true && !isDialogOpen && $('#game-grid').is(':visible');
}

// The visits of the app lists: counted up each time the PC list shows (showHostsMode()), which every way out of an app
// list passes, so that the answer to a press in an app list never acts on a later visit of a list, also of the same PC
var appListVisit = 0;

// The visit of the app list of host while it shows with nothing over it and has the keys (its grid, Views.Apps, or its
// header, Views.AppsNav), else null (e.g. a start from a deep link while a dialog is open). A press that waits for the
// PC takes it, and what the answer shows (a question, the list built again) waits for isAppListVisitShown().
function appListVisitOf(host) {
  var hasKeys = typeof Views === 'undefined' || Navigation.isCurrent(Views.Apps) || Navigation.isCurrent(Views.AppsNav);
  return hasKeys && isAppListShownFor(host) ? appListVisit : null;
}

// Whether the app list of host still shows with the keys in the visit of a press (appListVisitOf()), i.e. the user
// neither left it (RETURN to the PC list, perhaps back again, or another PC) nor opened something over it meanwhile
function isAppListVisitShown(host, visit) {
  return visit !== null && appListVisitOf(host) === visit;
}

// The app with the ID appId in the app list of host, or null when the list doesn't have it. A list from the cache of the
// host that lacks it is read once more from the host, since the app may be newer than the list that the TV read: an app
// added or changed on the PC since (Sunshine gives an app a new ID when its name or image changes), or started from
// another device. A list that was just read counts as it is (getAppList() reads it when the cache is empty, so the miss
// is final then). Fails like getAppById() when the list can't be read.
function findHostApp(host, appId) {
  var isCached = !!host._memCachedApplist;
  return host.getAppById(appId).then(function(app) {
    if (app || !isCached || typeof host.getAppListWithCacheFlush !== 'function') {
      return app;
    }
    console.log('%c[index.js, findHostApp]', 'color: green;', 'App ' + appId + ' is not in the app list that ' + host.hostname + ' sent before, reading the list again.');
    return host.getAppListWithCacheFlush().then(function() {
      return host.getAppById(appId);
    });
  });
}

// Close the audio output of the Web Audio backend that the key press of a start opened (startWebAudio() in startGame()),
// for a start that ends without a stream and without leaveStreamView() (messages.js), whose removeStreamView() closes it
// itself. A no-op with the other backends and when nothing is open (stopAudioScheduler() in audio.js).
function closeStartAudio() {
  if (isWebAudioBackendSelected() && typeof stopAudioScheduler === 'function') {
    stopAudioScheduler();
  }
}

// Read the app list of a PC anew, with its box art (Refresh apps in its menu, hostMenuDialog()), and say how it went:
// the number of apps it lists, that it lists none, that the list couldn't be read (and what to check before the next
// try), or that the PC no longer accepts this TV (getAppListWithCacheFlush() in utils.js marked it as not paired, which
// its card shows at once). The box art files of the PC are deleted (clearBoxArt() in utils.js), so its next app list
// downloads them again, and the box art of its grid that the app still holds goes as well (releaseAppGridBoxArt()).
function refreshHostApps(host) {
  snackbarLog('Refreshing the list of %1$s applications...', host.hostname);
  if (appGridBoxArt.serverUid === host.serverUid) {
    releaseAppGridBoxArt(null);
  }
  Promise.resolve().then(function() {
    return host.clearBoxArt();
  }).catch(function(error) {
    console.warn('%c[index.js, refreshHostApps]', 'color: green;', 'Warning: Failed to clear the box art of ' + host.hostname + ': ' + error);
  });
  host.getAppListWithCacheFlush().then(function(appList) {
    // No count for an empty list, which French gives the singular (0 application) and _n() the plural
    if (appList.length === 0) {
      snackbarLog('The app list of %1$s is up to date: no apps.', host.hostname);
    } else {
      snackbarLog('The app list of %1$s is up to date: %2$s.', host.hostname, _n('%1$s app', '%1$s apps', appList.length));
    }
  }, function(failed) {
    console.error('%c[index.js, refreshHostApps]', 'color: green;', 'Error: Failed to read the app list of ' + host.hostname + ': ' + failed);
    if (failed === HOST_REFUSED_TV_ERROR) {
      updateHostStatusIndicator(host);
      snackbarHostRefusedTv(host);
    } else {
      snackbarLogLong('The app list of %1$s couldn\'t be read. Make sure that Sunshine (or another GameStream host) is running on the PC, then try again.', host.hostname);
    }
  });
}

// Whether box art can show again in a grid of its host built later: an object URL of its Blob (makeBoxArtUrl() in
// utils.js), but not Sunshine's default box art, which is read again each time to see whether the app got box art
// meanwhile (NvHTTP.getBoxArt()), and not a data URL of a browser without object URLs
function isReusableBoxArt(url) {
  var blob = typeof boxArtBlob === 'function' ? boxArtBlob(url) : null;
  return !!blob && blob.size !== SUNSHINE_DEFAULT_BOX_ART_SIZE;
}

// Remember the box art URL of an app of the grid, freeing an earlier one of the same app
function rememberAppGridBoxArt(appId, url) {
  var old = appGridBoxArt.urls[appId];
  if (old && old !== url && typeof releaseBoxArtUrl === 'function') {
    releaseBoxArtUrl(old);
  }
  appGridBoxArt.urls[appId] = url;
}

// Free the box art of the grid for which isGone(url, appId) says so, or all of it without isGone (releaseBoxArtUrl() in
// utils.js, which leaves URLs alone that aren't its object URLs)
function releaseAppGridBoxArt(isGone) {
  Object.keys(appGridBoxArt.urls).forEach(function(appId) {
    var url = appGridBoxArt.urls[appId];
    if (!isGone || isGone(url, appId)) {
      delete appGridBoxArt.urls[appId];
      if (typeof releaseBoxArtUrl === 'function') {
        releaseBoxArtUrl(url);
      }
    }
  });
}

// Free the box art of the app grid when it belongs to the PC with serverUid, or to any PC for null, e.g. once the PC was
// deleted, so that no Blob of a deleted PC stays in memory
function forgetAppGridBoxArtOf(serverUid) {
  if (serverUid === null || appGridBoxArt.serverUid === serverUid) {
    releaseAppGridBoxArt(null);
    appGridBoxArt.serverUid = null;
  }
}

// Handle layout elements when displaying the Stream view
function showStreamMode() {
  if (typeof setUiView === 'function') {
    setUiView('stream');
  }
  console.log('%c[index.js, showStreamMode]', 'color: green;', 'Entering "Show Stream" mode.');
  $('#main-header').hide();
  $('#main-content').children().not('#listener, #loadingSpinner').hide();
  $('#main-content').addClass('fullscreen');
  $('#listener').addClass('fullscreen');
  $('#loadingSpinner').css('display', 'inline-block');
  // The box art downloads of the app grid would hold up the requests that start the stream (utils.js)
  if (typeof cancelBoxArtDownloads === 'function') {
    cancelBoxArtDownloads();
  }

  isInGame = true;
  // No host is polled during a stream (pollServer() in utils.js asks nothing while isInGame, but its loop went on and
  // redrew the card of the host every 5 seconds); the app list or the PC list after the stream starts it again
  stopPollingHosts();
  fullscreenWasmModule();
  handleOnScreenOverlays();
  Navigation.stop();
  watchGamepadsOfLaunchScreen();
}

// The gamepads stay read on the launch screen of a stream, where B cancels the start like RETURN
// (handleGamepadMenuInput()): the Wasm module reads them on its own input thread only once the stream connected, and
// the polling of the menus stops then ('Connection Established' in messages.js, stopGamepadsOfLaunchScreen()). For the
// start (showStreamMode()), and for the launch screen of a start once more after a stream that connected: the retry
// after no video (retryStreamStart()) and the reconnect with new settings (resumeStreamAfterSettingsChange()), whose
// stream stopped the polling, at 'Connection Established' or with the close of the Stream Menu, and whose
// showStreamMode() comes only after their delay and the refresh of the server info. The polling that starts again takes
// a fresh snapshot, so a button held from the stream or the Stream Menu doesn't count, and a held D-Pad or stick repeat
// is cancelled, since the menus are stopped.
function watchGamepadsOfLaunchScreen() {
  Controller.startWatching();
  resetGamepadMenuInput();
}

// The stream connected: the Wasm module reads the gamepads from now on (its input thread), so the polling of the menus,
// which went on during the launch screen for B (watchGamepadsOfLaunchScreen()), stops to keep the main thread free for
// the audio scheduler and the video player. The menus take a fresh snapshot of the gamepads when they resume.
function stopGamepadsOfLaunchScreen() {
  Controller.stopWatching();
  resetGamepadMenuInput();
}

// Maximize the size of the Wasm module by scaling and resizing appropriately
function fullscreenWasmModule() {
  var streamWidth = $('#selectResolution').data('value').split(':')[0];
  var streamHeight = $('#selectResolution').data('value').split(':')[1];
  var screenWidth = window.innerWidth;
  var screenHeight = window.innerHeight;

  var xRatio = screenWidth / streamWidth;
  var yRatio = screenHeight / streamHeight;

  var zoom = Math.min(xRatio, yRatio);

  var module = $('#wasm_module')[0];
  module.width = zoom * streamWidth;
  module.height = zoom * streamHeight;
  module.style.marginTop = ((screenHeight - module.height) / 2) + 'px';
}

// Handle on-screen overlays when the streaming session starts
function handleOnScreenOverlays() {
  // Find the existing toggle switch elements
  const disableWarningsSwitch = document.getElementById('disableWarningsSwitch');

  // Check if the disable warnings switch is checked, then hide or show the connection warning messages
  disableWarningsSwitch.checked ? $('#connection-warnings').css('display', 'none') : $('#connection-warnings').css('display', 'inline-block');

  // The performance statistics show once the first figures of the stream arrive (showPerformanceStats() in messages.js)
  showPerformanceStats('', false);
}

// The kinds of a start of the same app once more over the launch screen of the stream before it (startGame()): after no
// video arrived at the start of the stream and after the host answered its RTSP handshake with the key of an earlier
// start that it still held (retryStreamStart()), and with new settings from the Stream Menu
// (resumeStreamAfterSettingsChange())
const STREAM_RESTART_NO_VIDEO = 'noVideo';
const STREAM_RESTART_HELD_START = 'heldStart';
const STREAM_RESTART_SETTINGS = 'settings';

// Apollo answers the app list of a client without its permission 'List Apps' with one app of its own, 'Permission
// Denied' with the ID 114514 (Apollo src/nvhttp.cpp; Vibepollo names it 'Permission denied - enable "List
// applications" for this device in the host's Web UI'). Starting it can only fail, so the app explains instead what
// to allow (hostPermissionDialog()).
const HOST_PERMISSION_TILE_ID = '114514';

// Whether an app of the app list is the 'Permission Denied' tile of Apollo or Vibepollo
function isHostPermissionTile(app) {
  return !!app && String(app.id) === HOST_PERMISSION_TILE_ID && /^permission denied/i.test(String(app.title || ''));
}

// The UUID of the 'Terminate' tile of Apollo and Vibepollo (TERMINATE_APP_UUID of their src/process.h), which they list
// while an app runs, and which ends that app on the host and answers the launch with 410 'App terminated.'
const HOST_TERMINATE_TILE_UUID = 'E16CBE1B-295D-4632-9A76-EC4180C857D3';

// Whether an app of the app list is the 'Terminate' tile of Apollo or Vibepollo, which starts without the question to
// quit the running app first, since ending it is what it does
function isHostTerminateTile(app) {
  return !!app && String(app.uuid || '').toUpperCase() === HOST_TERMINATE_TILE_UUID;
}

// What the answer of the host to a launch or resume request means when it starts no session (a status code other than
// 200): 'notice' for 410, which Apollo and Vibepollo answer when one of their control tiles did its job without a
// stream (Terminate, and Disconnect of Remote Monitor or Remote Input in Vibepollo) or when Vibepollo asks to launch
// an app again within 60 seconds to confirm it (Apollo and Vibepollo src/nvhttp.cpp; StreamLight shows it as a message
// too, app/streaming/session.cpp); 'permission' for 403 'Permission denied', which a client without the permission to
// launch apps gets; 'error' for anything else
function classifyLaunchAnswer(statusCode, statusMessage) {
  if (String(statusCode) === '410') {
    return 'notice';
  }
  if (String(statusCode) === '403' && /permission denied/i.test(String(statusMessage || ''))) {
    return 'permission';
  }
  return 'error';
}

// Explain what to allow when Apollo or Vibepollo doesn't let this TV start apps: after its 'Permission Denied' tile,
// or with the message of the host after a launch that it answered with 'Permission denied'. Apollo gives full
// permissions only to the first client paired with it (Apollo README), so a TV paired later may see the apps without
// starting them, or neither.
function hostPermissionDialog(host, hostMessage) {
  var text = t('%1$s doesn\'t allow this TV to start apps. In the web UI of Apollo or Vibepollo, open the paired devices (Device Management or Client Management) and allow "List Apps", "Launch Apps" and the input permissions for this TV. Then open the PC again.', host.hostname);
  if (hostMessage) {
    text += '\n\n' + t('The PC says: %1$s', hostMessage);
  }
  warningDialog(t('Permission needed'), formatDialogText(text));
}

// Return to the app list after a launch or resume request that the host answered without a session: a notice of
// Apollo or Vibepollo shows as information (the running app may have ended, so the server info is refreshed first), a
// missing permission with the advice of hostPermissionDialog(), and anything else as an error
function endLaunchWithAnswer(host, statusCode, statusMessage) {
  var kind = classifyLaunchAnswer(statusCode, statusMessage);
  console.warn('%c[index.js, endLaunchWithAnswer]', 'color: green;', 'Warning: The host answered the launch with ' + statusCode + ' (' + statusMessage + '), taken as ' + kind + '.');
  stopHeartbeatOfFailedStart('the host answered the launch with ' + statusCode);
  closeStartAudio();
  var backToApps = function() {
    showApps(host).then(() => {
      // Scroll to the current game row
      Navigation.switch();
      // Switch to Apps view
      Navigation.change(Views.Apps);
      if (kind === 'permission') {
        hostPermissionDialog(host, statusMessage);
      }
    }, logFailedAppList);
  };
  if (kind === 'notice') {
    // 'App terminated.' after the Terminate tile; the other notices tell what to do, e.g. to launch the app again
    var notice = statusMessage === 'App terminated.' ? t('%1$s ended the running app.', host.hostname) : String(statusMessage || '');
    snackbarLogLong(notice);
    host.refreshServerInfo().then(backToApps, backToApps);
    return;
  }
  if (kind === 'error') {
    snackbarLogLong('Error %1$s: %2$s', statusCode, statusMessage);
  }
  backToApps();
}

// End the heartbeat of a stream whose launch or resume request failed (diagnostics.js): such a start returns to the app
// list without leaveStreamView() (messages.js), and a heartbeat that kept running in the menus would report a stream
// that never ran at the next start of the app
function stopHeartbeatOfFailedStart(reason) {
  if (typeof StreamHeartbeat !== 'undefined') {
    StreamHeartbeat.stop(reason);
  }
}

// Read the answer of a host to a launch or resume request: { statusCode, statusMessage, sessionUrl }, or { problem } for
// an answer that no GameStream host sends, which says what it is for the log (but not the answer itself, which can hold
// anything): an empty one, only the XML declaration, which Sunshine answers with HTTP 200 when an error interrupted the
// request (src/nvhttp.cpp of Sunshine, 'Property tree is empty' in its log; e.g. issue 5234 of Sunshine on Linux), one
// that isn't XML ($.parseXML() throws, e.g. for the 'Bad Request' of other software on the port), or XML without a root
// element with a status code. Before 2.3.2 the parse threw inside the handler of the answer, which left the launch
// screen up until RED, and an answer without a status code showed 'Error : '.
function readStreamStartAnswer(answer) {
  var text = answer === undefined || answer === null ? '' : String(answer);
  if (text.trim() === '') {
    return { problem: 'an empty answer' };
  }
  if (/^\s*<\?xml[^>]*\?>\s*$/.test(text)) {
    return { problem: 'only the XML declaration, which Sunshine sends when an error interrupted the request ("Property tree is empty" in its log)' };
  }
  var xml = null;
  try {
    xml = $.parseXML(text);
  } catch (error) {
    xml = null;
  }
  if (!xml) {
    return { problem: 'no XML (' + text.length + ' characters)' };
  }
  var root = $(xml).find('root').first();
  if (root.length === 0) {
    return { problem: 'XML without a root element' };
  }
  var statusCode = root.attr('status_code');
  if (statusCode === undefined || String(statusCode).trim() === '') {
    return { problem: 'a root element without a status code' };
  }
  return {
    statusCode: statusCode,
    statusMessage: root.attr('status_message'),
    sessionUrl: root.find('sessionUrl0').text().trim(),
  };
}

// End the start of a stream whose launch or resume request brought no stream, back to the app list: the launch screen
// goes at once (leaveStreamView() in messages.js), and the app list shows once the server info was refreshed. A request
// that is still on its way is let go of (cancelStreamStartRequests() in messages.js), since the refresh would wait
// behind it on the one HTTP thread of the module. reason goes to the heartbeat of the diagnostic log.
function endStreamStart(host, reason) {
  streamLaunchId++;
  isInGame = false;
  wasmSessionStarted = false;
  if (typeof cancelStreamStartRequests === 'function') {
    cancelStreamStartRequests(0);
  }
  leaveStreamView(host);
  stopHeartbeatOfFailedStart(reason);
}

// Watch the launch or resume request of the start launchId: if the host doesn't answer it within
// STREAM_START_REQUEST_TIMEOUT_MS (utils.js), the start ends with a message (endStreamStartWithoutAnswer()). Returns the
// function that ends the watch, which the handlers of the answer and of the failure call.
function limitStreamStartRequest(host, launchId, isResume, title) {
  var timer = setTimeout(function() {
    endStreamStartWithoutAnswer(host, launchId, isResume, title);
  }, STREAM_START_REQUEST_TIMEOUT_MS);
  return function() {
    clearTimeout(timer);
  };
}

// End a start whose launch or resume request the host didn't answer within STREAM_START_REQUEST_TIMEOUT_MS: a command
// that the host runs before the app (a prep command of the app or a global one, for which Sunshine, Apollo, Vibepollo
// and Vibeshine wait without a limit) may wait on the PC, e.g. for input or a confirmation, or the PC went away during
// the request. The request is canceled in the module, so the refresh of the server info and the requests of the app
// list can go out. The host may still start the app, as with a start cancelled with RED, so the next start waits for
// its hold (the handler of the canceled request remembers it). Not when the start ended meanwhile, e.g. with RED.
function endStreamStartWithoutAnswer(host, launchId, isResume, title) {
  if (launchId !== streamLaunchId || isInGame !== true) {
    return;
  }
  var seconds = Math.round(STREAM_START_REQUEST_TIMEOUT_MS / 1000);
  console.warn('%c[index.js, endStreamStartWithoutAnswer]', 'color: green;', 'Warning: ' + host.hostname + ' didn\'t answer the ' + (isResume ? 'resume' : 'launch') +
    ' request within ' + seconds + ' s (e.g. since a command of the app waits on the PC), ending the start.');
  endStreamStart(host, 'the host didn\'t answer the ' + (isResume ? 'resume' : 'launch') + ' request');
  snackbarLogLong('%1$s didn\'t answer the start of %2$s within %3$s seconds. A command that Sunshine (or another GameStream host) runs before the app, e.g. to switch the display, may be waiting on the PC. End it or restart Sunshine, then start the app again.',
    host.hostname, title, seconds);
}

// End a start whose launch or resume request the host answered with something that no host sends (readStreamStartAnswer()),
// e.g. Sunshine after an error inside the request. No hold is remembered: a host that took the start answers it.
function endStreamStartWithInvalidAnswer(host, isResume, title, problem) {
  console.error('%c[index.js, endStreamStartWithInvalidAnswer]', 'color: green;', 'Error: The answer of ' + host.hostname + ' to the ' + (isResume ? 'resume' : 'launch') +
    ' request is ' + problem + ', ending the start.');
  endStreamStart(host, 'the host answered the ' + (isResume ? 'resume' : 'launch') + ' request with an invalid answer');
  snackbarLogLong('%1$s answered the start of %2$s with an invalid reply, e.g. after an error in Sunshine (or another GameStream host). Check the log of Sunshine (or the other host) on the PC, then start the app again.',
    host.hostname, title);
}

// Hands the setting that the start request has no room for to the module right before it: the 34 arguments of
// startStream() are fixed (tests/unit/embind-arity.test.js). The module takes it for that start only and starts
// without it as before, with the picture prioritized (setNextStreamOptions() in wasm/main.cpp), so a failed call is
// logged and the start goes on.
function sendNextStreamOptions(videoQos) {
  try {
    Module.setNextStreamOptions(videoQos);
  } catch (error) {
    console.error('%c[index.js, sendNextStreamOptions]', 'color: green;', 'Error: the module did not take the options of the next stream: ' + error);
  }
}

// Start the given appID. If another app is running, offer to quit it. Otherwise, if the given app is already running, just resume it.
// restartKind marks the start of the same app once more, which the launch screen of the stream before it still shows
// for: STREAM_RESTART_NO_VIDEO after no video arrived and STREAM_RESTART_HELD_START after the host still held an earlier
// start (retryStreamStart()), STREAM_RESTART_SETTINGS after the Stream Menu changed the bitrate or the surround audio
// quality (resumeStreamAfterSettingsChange()), with restartChange, what it changed ({ bitrateMbps, surroundQuality }, see
// restartStreamWithSettings()). Before its launch or resume request, a start waits until the hold of an earlier start
// of this TV that the host may still have is over (waitForHeldHostStart()).
function startGame(host, appID, restartKind, restartChange) {
  var isRestart = !!restartKind;
  if (!host || !host.paired) {
    console.error('%c[index.js, startGame]', 'color: green;', 'Error: Attempted to start a game, but the host was not initialized properly! Host object: ', host);
    // The launch screen of a start once more still shows, which nothing else would end
    if (isRestart) {
      endStreamRestart(restartKind, 'the host is not paired', restartChange);
    } else if (host) {
      // A check while the app list showed found that the PC no longer accepts this TV (markRefusedByHost() of utils.js),
      // after which OK on an app did nothing before 2.3.3
      snackbarHostRefusedTv(host);
    }
    return;
  }
  // Don't start a stream while the app is in the background (e.g. the delayed start after quitting another app, or a
  // deep link that arrives while hidden), see the visibilitychange listener
  if (document.visibilityState === 'hidden') {
    console.warn('%c[index.js, startGame]', 'color: green;', 'Warning: Not starting app ' + appID + ' while Moonlight is in the background.');
    // A start once more ends as the visibilitychange listener ends a start (endStreamInBackground())
    if (isRestart && isInGame === true) {
      cancelStreamLaunch();
    }
    return;
  }
  // Ignore a second start (e.g. from a Smart Hub deep link) while a stream is starting or running
  if (isInGame && !isRestart) {
    console.warn('%c[index.js, startGame]', 'color: green;', 'Warning: Ignoring the start of app ' + appID + ' while a stream is active.');
    return;
  }
  // Nor a start, from any entry point, of a stream to a PC that 'Shut down or restart the PC' turns off in a moment:
  // the stream would end when the PC goes off, and the app that it started would stay as the PC left it. It says so
  // instead (refuseStreamBeforePcPowerOff() in menus.js).
  if (!isRestart && typeof refuseStreamBeforePcPowerOff === 'function' && refuseStreamBeforePcPowerOff(host)) {
    return;
  }
  // The power request of a session of the menu of a PC (startPcPowerSession()) for this start: a new start takes it from
  // pcPowerOfNextStart, and a start once more keeps the one of its stream (menus.js)
  var powerRequest = typeof streamPcPower === 'undefined' ? null :
    (!isRestart || restartKind === STREAM_RESTART_SETTINGS) ? pcPowerOfNextStart : streamPcPower;
  // Nor any other start while such a session prepares its own, e.g. of the app under the selection of its app list by
  // the second press of a double OK, which would replace the shutdown
  if (!isRestart && !powerRequest && isPcPowerSessionStarting()) {
    console.warn('%c[index.js, startGame]', 'color: green;', 'Warning: Ignoring the start of app ' + appID + ' while the PC is about to be shut down or restarted.');
    return;
  }
  // A session that shuts down or restarts the PC isn't the app that the user played: the app list of the PC keeps its
  // selection, and the order 'Recently played' doesn't put it first
  if (!powerRequest) {
    localStorage.setItem('lastOpenedApp_' + host.serverUid, appID);
  }

  // Number this launch, so that the replies of the host are ignored once the launch was cancelled or a newer one
  // started (see cancelStreamLaunch)
  var launchId = ++streamLaunchId;
  if (!isRestart && powerRequest && pcPowerSessionStart !== null) {
    pcPowerSessionStart.launchId = launchId;
  }
  streamLaunchHost = host;
  streamLaunchAppId = appID;
  streamLaunchAnsweredAt = 0;
  // Each kind of start once more runs once per launch (retryStreamStart()); a reconnect with new settings is a launch of
  // its own, which still gets them
  if (!restartKind || restartKind === STREAM_RESTART_SETTINGS) {
    streamRetried = {};
  } else {
    streamRetried[restartKind] = true;
  }
  pendingStreamRestart = null;
  // A start once more is for the app of the stream before it, whose title its messages name
  if (!isRestart) {
    streamLaunchAppTitle = '';
  }
  wasmSessionStarted = false;
  isStreamConnected = false;
  // The Stream Menu state of an earlier stream doesn't belong to this one (menus.js)
  streamMouseEmulationActive = false;
  quitAppAfterStream = false;
  // The power request of a session of the menu of a PC (startPcPowerSession()) goes with its start, and with a start once
  // more of it (retryStreamStart()); every other start, also the reconnect for new settings, has none (menus.js)
  if (typeof streamPcPower !== 'undefined' && (!isRestart || restartKind === STREAM_RESTART_SETTINGS)) {
    streamPcPower = powerRequest;
  }
  // The graph of the full statistics starts with this stream (messages.js)
  resetStatsGraph();
  isStreamVideoTrackClosed = false;
  streamVideoTrackCloseReason = -1;
  streamHiddenCount = 0;
  streamVideoTrackCloseCount = 0;

  var startWebAudio = function() {
    if (isWebAudioBackendSelected()) {
      // Publish the clock sync setting to the audio scheduler in platform/audio.js
      window._mlAudioClockSync = $('#audioClockSyncSwitch').parent().hasClass('is-checked');
      startAudioScheduler();
    }
  };
  // Start the audio scheduler of the Web Audio backend while we are still running inside the
  // handler of the key press that started the stream, because the audio context of a device
  // with an autoplay policy can only be created from a user gesture. A start once more has no key press, and starts it
  // right after its start request instead: the stop of the stream before it closes the scheduler from the queue of the
  // WebAssembly module (AudDecCleanup() in wasm/auddec.cpp), which the start request runs through at the latest.
  if (!isRestart) {
    startWebAudio();
  }

  // The app list of the host couldn't be read: getAppById() asks the host for it when the cache of the host is empty
  // (e.g. after a failed poll), and fails with that request. A start once more ends, since its launch screen still
  // shows, which stayed for good before 2.3.2. A start from the app list, where OK otherwise seemed to do nothing, says
  // so and closes the audio scheduler that its key press opened; a PC that answered the list with its 401 answer, which
  // marked it as not paired (getAppListWithCacheFlush() in utils.js), no longer accepts this TV, which it then says.
  var endWithoutAppList = function(failedAppList) {
    endPcPowerSessionStart(launchId);
    if (failedAppList === HOST_REFUSED_TV_ERROR) {
      updateHostStatusIndicator(host);
    }
    if (launchId !== streamLaunchId) {
      return;
    }
    if (isRestart) {
      endStreamRestart(restartKind, 'the app list of the host could not be read', restartChange);
      return;
    }
    if (failedAppList === HOST_REFUSED_TV_ERROR) {
      snackbarHostRefusedTv(host);
    } else {
      snackbarLogLong('Unable to retrieve your list of apps at this time. Please refresh the list of apps or try again later!');
    }
    closeStartAudio();
  };

  // The visit of the app list at the press (appListVisitOf()): what the start shows once the PC answered (the question
  // to quit the running app, the list built again, and since 2.3.5 the stream itself) is dropped when the user left that
  // list meanwhile, e.g. with RETURN to the PC list while the server info was on its way. A start once more has no press.
  var pressVisit = isRestart ? null : appListVisitOf(host);

  // Refresh the server info, because the user might have quit the game
  host.refreshServerInfo().then(function(ret) {
    host.getAppById(appID).then(function(appToStart) {
      // A session of the menu of a PC shows its launch screen from here on, or a dialog
      endPcPowerSessionStart(launchId);
      if (launchId !== streamLaunchId) {
        return;
      }
      // The tile of an app that the PC no longer lists (its list was read again meanwhile, e.g. by the 10th poll or by
      // findHostApp()), where OK threw before 2.3.3: the grid is built again from the list, while it still shows in the
      // visit of the press. Built after RETURN, it replaced the view of the PC list, whose keys then went to the hidden
      // grid (2.3.3 in testing). A start once more ends below.
      if (!appToStart && !isRestart) {
        console.warn('%c[index.js, startGame]', 'color: green;', 'Warning: App ' + appID + ' is no longer in the app list of ' + host.hostname + '.');
        closeStartAudio();
        if (!isAppListVisitShown(host, pressVisit)) {
          console.log('%c[index.js, startGame]', 'color: green;', 'Not showing the app list of ' + host.hostname + ' again, since it no longer shows.');
          return;
        }
        snackbarLogLong('The selected app is no longer available on this PC. Showing the current app list.');
        showApps(host).then(function() {
          Navigation.switch();
          Navigation.change(Views.Apps);
        }, logFailedAppList);
        return;
      }
      // The 'Permission Denied' tile of Apollo or Vibepollo is never started
      if (isHostPermissionTile(appToStart)) {
        console.warn('%c[index.js, startGame]', 'color: green;', 'Warning: Not starting the Permission Denied tile of ' + host.hostname + '.');
        if (!isRestart) {
          closeStartAudio();
        }
        hostPermissionDialog(host, '');
        return;
      }
      // A start once more only resumes the app that ran a moment ago, and asks nothing: one that can't ends
      // (endStreamRestart()). The reconnect with new settings also ends when nothing runs on the host any more (the
      // game closed on the PC meanwhile), instead of launching the game anew; the retry after no video may launch it.
      if (isRestart && (!appToStart || (host.currentGame != 0 && host.currentGame != appID) ||
          (restartKind === STREAM_RESTART_SETTINGS && host.currentGame == 0))) {
        endStreamRestart(restartKind, 'the app ' + appID + ' is not available, no longer runs or another app runs on the host', restartChange);
        return;
      }
      if (host.currentGame != 0 && host.currentGame != appID && !isHostTerminateTile(appToStart)) {
        var askToQuit = function(currentApp) {
          // The question waits for the server info, and for the list when the cache lacks the running app
          // (findHostApp()); meanwhile the user may have started something else or left the app list of the press,
          // which the question then no longer fits. A press while the list didn't show with the keys asks as before.
          if (launchId !== streamLaunchId || (pressVisit !== null && !isAppListVisitShown(host, pressVisit))) {
            console.log('%c[index.js, startGame]', 'color: green;', 'Not asking to quit the running app of ' + host.hostname + ', since the app list no longer shows.');
            if (launchId === streamLaunchId) {
              closeStartAudio();
            }
            return;
          }
          // Find the existing overlay and dialog elements
          var quitAppOverlay = document.querySelector('#quitAppDialogOverlay');
          var quitAppDialog = document.querySelector('#quitAppDialog');

          // The running app by its title, or by the PC when the list of the PC doesn't have it (or can't be read)
          document.getElementById('quitAppDialogText').innerHTML = currentApp ?
            t('%1$s is already running. Would you like to quit it and start %2$s?', escapeHTML(currentApp.title), escapeHTML(appToStart.title)) :
            t('Another app is running on %1$s. Would you like to quit it and start %2$s?', escapeHTML(host.hostname), escapeHTML(appToStart.title));

          // Show the dialog and push the view
          quitAppOverlay.style.display = 'flex';
          quitAppDialog.showModal();
          isDialogOpen = true;
          pushConfirmationView(Views.QuitAppDialog);

          // Cancel the operation if the Cancel button is pressed
          $('#cancelQuitApp').off('click');
          $('#cancelQuitApp').on('click', function() {
            console.log('%c[index.js, startGame]', 'color: green;', 'Closing app dialog and returning.');
            quitAppOverlay.style.display = 'none';
            quitAppDialog.close();
            isDialogOpen = false;
            Navigation.pop();
            closeStartAudio();
          });

          // Quit the running app if the Continue button is pressed
          $('#continueQuitApp').off('click');
          $('#continueQuitApp').on('click', function() {
            console.log('%c[index.js, startGame]', 'color: green;', 'Quitting game, closing app dialog, and returning.');
            // The start after the quit opens its own audio output
            closeStartAudio();
            // The quit can take several seconds (Sunshine answers /cancel once the game closed), and RETURN meanwhile
            // means "never mind": once the user left the app list of the press, neither the list is built again
            // (stopGame()) nor does the view change or the new app start, which before 2.3.3 replaced the PC list
            // with the app list and started the app there. A press while the list didn't show with the keys (null)
            // goes on as before.
            var isPressListShown = function() {
              return pressVisit === null || isAppListVisitShown(host, pressVisit);
            };
            stopGame(host, function(quitSucceeded) {
              setTimeout(() => {
                if (!isPressListShown()) {
                  return;
                }
                // Scroll to the current game row
                Navigation.switch();
                // Switch to Apps view
                Navigation.change(Views.Apps);
              }, 1500);
              // Start the new app only once the host quit the running one, which would otherwise ask again
              if (quitSucceeded) {
                // Please, don't infinite loop with recursion
                setTimeout(() => {
                  if (!isPressListShown()) {
                    console.log('%c[index.js, startGame]', 'color: green;', 'Not starting app ' + appID + ' after the quit, since the app list of ' + host.hostname + ' no longer shows.');
                    return;
                  }
                  startGame(host, appID);
                }, 3000);
              }
            }, pressVisit);
            quitAppOverlay.style.display = 'none';
            quitAppDialog.close();
            isDialogOpen = false;
            Navigation.pop();
          });

          return;
        };
        findHostApp(host, host.currentGame).then(askToQuit, function(failedCurrentApp) {
          console.error('%c[index.js, startGame]', 'color: green;', 'Error: Failed to get the current running app from ' + host.hostname + '\n Returned error was: ' + failedCurrentApp + '!', '\n Host object: ' + '\n', host, '\n' + host.toString()); // Logging both object (for console) and toString-ed object (for text logs)
          // The list read once more found that the PC no longer accepts this TV, which marked it as not paired
          // (getAppListWithCacheFlush() in utils.js): neither the quit nor the start can be sent, so this says so
          // instead of the question
          if (failedCurrentApp === HOST_REFUSED_TV_ERROR) {
            updateHostStatusIndicator(host);
            if (launchId === streamLaunchId) {
              snackbarHostRefusedTv(host);
              closeStartAudio();
            }
            return;
          }
          // The quit doesn't need the list: ask by the name of the PC
          askToQuit(null);
        });
        return;
      }

      // The user left the app list of the press while the server info was on its way, e.g. with RETURN or B of a
      // controller to the PC list, or opened the menu of an app over it with CH+: the start is dropped, as RETURN or B on
      // its launch screen would cancel it. Up to 2.3.4 the stream started anyway, over the PC list or under the menu of
      // the app, and the end of the stream went back to the app list (leaveStreamView() in messages.js) while the PC list
      // showed, so that its keys went to the hidden grid. A start without a press (a start once more, a Smart Hub deep
      // link while the list didn't show with the keys) goes on.
      if (!isRestart && pressVisit !== null && !isAppListVisitShown(host, pressVisit)) {
        console.log('%c[index.js, startGame]', 'color: green;', 'Not starting app ' + appID + ', since its app list no longer shows.');
        closeStartAudio();
        return;
      }

      // Retrieve all stream configuration options from the Settings view
      var streamWidth = $('#selectResolution').data('value').split(':')[0];
      var streamHeight = $('#selectResolution').data('value').split(':')[1];
      var frameRate = $('#selectFramerate').data('value').toString();
      var bitrate = parseFloat($('#bitrateSlider').val()) * 1000;
      var rikey = generateRemoteInputKey();
      var rikeyid = generateRemoteInputKeyId();
      // The diagnostic log hides the remote input key of this start wherever it appears (diagnostics.js)
      if (typeof hideDiagnosticValue === 'function') {
        hideDiagnosticValue('rikey', rikey);
      }
      var gamepadMask = getConnectedGamepadMask();
      const framePacing = $('#framePacingSwitch').parent().hasClass('is-checked') ? 1 : 0;
      const optimizeGamesSetting = $('#optimizeGamesSwitch').parent().hasClass('is-checked');
      // What the host is asked for, which GeForce Experience gets only where it is safe (getGameOptimizationsRequest())
      const optimizeGames = getGameOptimizationsRequest(host, streamWidth, streamHeight, frameRate, optimizeGamesSetting);
      const rumbleFeedback = $('#rumbleFeedbackSwitch').parent().hasClass('is-checked') ? 1 : 0;
      const mouseEmulation = $('#mouseEmulationSwitch').parent().hasClass('is-checked') ? 1 : 0;
      // The button mapping and the stick calibration of the controllers, as text for the module (button_mapping.js)
      const controllerMappings = serializeButtonMappings(buttonMappings);
      var controllerType = $('#selectControllerType').data('value').toString();
      var audioBackend = $('#selectAudioBackend').data('value').toString();
      // The audio configuration of the settings, and the one that this stream asks the host for, in the launch or resume
      // request and in the start request: stereo with the Web Audio backend (getStreamAudioConfig())
      const audioConfigSetting = $('#selectAudio').data('value').toString();
      var audioConfig = getStreamAudioConfig(audioConfigSetting, audioBackend);
      // The setting goes to the module for every audio configuration; the module applies it to 5.1 and 7.1 only
      // (audio_capabilities.hpp)
      var surroundQuality = getSurroundQuality();
      const audioSync = $('#audioSyncSwitch').parent().hasClass('is-checked') ? 1 : 0;
      const audioJitter = parseInt($('#jitterSlider').val());
      const playHostAudio = $('#playHostAudioSwitch').parent().hasClass('is-checked') ? 1 : 0;
      // The host always keeps sending audio during silence (continuousAudio=1 of the launch and resume requests in
      // utils.js); the switch of earlier versions for an A/B test is gone
      const continuousAudio = 1;
      const decryptHostAudio = $('#decryptHostAudioSwitch').parent().hasClass('is-checked') ? 1 : 0;
      // 'Prioritize sound on Wi-Fi': off asks the host to send the audio without QoS (DSCP) on the local network, while
      // the video keeps its QoS unless the switch below is off (disableAudioQos in moonlight-common-c/src/Limelight.h)
      const audioQos = $('#audioQosSwitch').parent().hasClass('is-checked') ? 1 : 0;
      // 'Prioritize picture on Wi-Fi': off asks the host to send the video without QoS (DSCP) on the local network, while
      // the audio keeps its QoS unless the switch above is off (disableVideoQos in moonlight-common-c/src/Limelight.h)
      const videoQos = $('#videoQosSwitch').parent().hasClass('is-checked') ? 1 : 0;
      var videoCodec = $('#selectCodec').data('value').toString();
      const hdrMode = $('#hdrModeSwitch').parent().hasClass('is-checked') ? 1 : 0;
      const fullRange = $('#fullRangeSwitch').parent().hasClass('is-checked') ? 1 : 0;
      const gameMode = $('#gameModeSwitch').parent().hasClass('is-checked') ? 1 : 0;
      const disableWarnings = $('#disableWarningsSwitch').parent().hasClass('is-checked') ? 1 : 0;
      // The level as the launch starts, for the log: the start request reads it again, since YELLOW can step it while
      // the launch request is on its way (remoteControllerHandler() in remote_controller.js)
      const performanceStats = getPerformanceStatsLevel();
      const refFrameInvalidation = $('#refFrameInvalidationSwitch').parent().hasClass('is-checked') ? 1 : 0;
      const hdrMetadata = $('#hdrMetadataSwitch').parent().hasClass('is-checked') ? 1 : 0;

      // Update the network connection summary for the performance statistics
      updateStreamNetworkInfo();

      console.log('%c[index.js, startGame]', 'color: green;', 'startRequest:' + 
      '\n Host address: ' + host.address + ':' + host.httpPort + 
      '\n Video resolution: ' + streamWidth + 'x' + streamHeight + 
      '\n Video frame rate: ' + frameRate + ' FPS' + 
      '\n Video bitrate: ' + bitrate + ' Kbps' + 
      '\n Video frame pacing: ' + framePacing + 
      '\n Optimize game settings: ' + optimizeGames + (optimizeGamesSetting && !optimizeGames ? ' (not sent to GeForce Experience at this resolution and frame rate)' : '') +
      '\n Rumble feedback: ' + rumbleFeedback + 
      '\n Mouse emulation: ' + mouseEmulation + 
      '\n Button mapping: ' + (controllerMappings ? controllerMappings.split('\n').length + ' controller lines' : 'none') +
      '\n Audio backend: ' + audioBackend + 
      '\n Audio configuration: ' + audioConfig + (audioConfig !== audioConfigSetting ? ' (the Web Audio backend plays stereo; the setting is ' + audioConfigSetting + ')' : '') +
      '\n Surround audio quality: ' + surroundQuality +
      '\n Audio synchronization: ' + audioSync + 
      '\n Audio jitter buffer: ' + audioJitter + ' ms' +
      '\n Play host audio: ' + playHostAudio + 
      '\n Continuous audio from the host: ' + continuousAudio +
      '\n Decrypt host audio: ' + decryptHostAudio + 
      '\n Prioritize sound on Wi-Fi (audio QoS on the local network): ' + audioQos +
      '\n Prioritize picture on Wi-Fi (video QoS on the local network): ' + videoQos +
      '\n Video codec: ' + videoCodec + 
      '\n Video HDR mode: ' + hdrMode + 
      '\n Full color range: ' + fullRange + 
      '\n Game Mode: ' + gameMode + 
      '\n Disable connection warnings: ' + disableWarnings + 
      '\n Performance statistics: ' + performanceStats + ' (0 off, 1 compact, 2 full)' +
      '\n Reference frame invalidation: ' + refFrameInvalidation +
      '\n HDR static metadata: ' + hdrMetadata +
      '\n Controller type sent to the PC: ' + controllerType);

      // Hide on-screen overlays until the streaming session begins
      $('#connection-warnings, #performance-stats').text('');

      // Shows a loading message to launch the application and start stream mode, or what a reconnect changed
      $('#loadingSpinnerMessage').text(restartKind === STREAM_RESTART_SETTINGS ?
        getStreamReconnectMessage(restartChange || {}) : t('Starting %1$s...', appToStart.title));
      streamLaunchAppTitle = appToStart.title;
      streamBitrateMbps = parseFloat($('#bitrateSlider').val());
      streamSurroundQuality = surroundQuality;
      // The line of the full statistics about this start: the app as System information names it, and its sound
      streamBuildInfo = getStreamBuildInfo(appInfo.name + (checkForceGMVariant() ? '-ForceGM' : '') + ' ' + getBuildVersion(appInfo.version),
        audioBackend, audioConfig, surroundQuality);
      // The order 'Recently played' of the app list puts the app first once the host accepted its start, but never the
      // Terminate tile of Apollo or Vibepollo, which ends an app instead of streaming one (menus.js)
      var rememberStartedApp = function() {
        if (typeof rememberRecentApp === 'function' && !isHostTerminateTile(appToStart) && !powerRequest) {
          rememberRecentApp(host.serverUid, appToStart, getAppGridApps(host.serverUid));
        }
      };
      // Show the app and its box art on the launch screen (launcher.js)
      // A session of the menu of a PC says over the title what it is for
      if (typeof Launcher !== 'undefined') {
        Launcher.prepareStart(host, appID, appToStart.title, powerRequest ? (powerRequest.kind === 'restart' ? 'Restart the PC' : 'Shut down the PC') : null);
      }
      // A new stream starts a new session of the diagnostic log and its heartbeat; a start once more of the same stream
      // stays in its session (diagnostics.js)
      if (!isRestart) {
        DiagnosticLog.startSession('stream');
        StreamHeartbeat.start();
        // A new session may get the message about sound that keeps the TV busy again (messages.js)
        audioOverloadWarning = false;
      }
      showStreamMode();

      // The host may still hold an earlier start of this TV that never connected, and would drop this one meanwhile
      // (rememberHeldHostStart()): wait until that hold is over, with a countdown on the launch screen. This comes after
      // the refresh of the server info, which the one HTTP thread of the module sends only once the answer to the request
      // of a start that was just cancelled arrived, so that its hold is known by now.
      waitForHeldHostStart(host, launchId).then(function(goOn) {
        if (!goOn) {
          return;
        }
        // Check if user wants to resume the already-running app
        if (host.currentGame == appID) {
          // The start ends with a message if the host doesn't answer within STREAM_START_REQUEST_TIMEOUT_MS
          var stopResumeLimit = limitStreamStartRequest(host, launchId, true, appToStart.title);
          // If the app is already running, we can just resume it
          return host.resumeApp(
            streamWidth + 'x' + streamHeight + 'x' + frameRate, // Resolution and frame rate
            optimizeGames, // Optimize game settings (SOPS)
            rikey, rikeyid, // Remote input key and key ID
            hdrMode, // Auto HDR video streaming
            playHostAudio, // Play audio on host and client device
            getSurroundAudioInfo(audioConfig), // Surround channel mask << 16 | Surround channel count
            gamepadMask, // Connect gamepad mask
            continuousAudio // Audio packets also during silence
          ).then(function(launchResult) {
            stopResumeLimit();
            if (launchId !== streamLaunchId) {
              console.log('%c[index.js, startGame]', 'color: green;', 'Ignoring the reply to a cancelled resume request.');
              rememberCancelledStartAnswer(host, launchResult);
              return;
            }
            // An answer that isn't one of a host ended nowhere before 2.3.2 (readStreamStartAnswer())
            var answer = readStreamStartAnswer(launchResult);
            if (answer.problem) {
              endStreamStartWithInvalidAnswer(host, true, appToStart.title, answer.problem);
              return;
            }
            var status_code = answer.statusCode;
            var status_message = answer.statusMessage;
            if (status_code != 200) {
              $('#loadingSpinnerMessage').text('');
              endLaunchWithAnswer(host, status_code, status_message);
              return;
            }
            // The host holds this start from now on until its stream connects (rememberHeldHostStart())
            streamLaunchAnsweredAt = performance.now();
            var sessionUrl = answer.sessionUrl;
            // Start stream request with the codec modes from the encoder probe of this resume request
            prepareStreamStart(host).then(function(codecModes) {
              if (launchId !== streamLaunchId) {
                console.log('%c[index.js, startGame]', 'color: green;', 'Not starting the stream of a cancelled resume request.');
                return;
              }
              wasmSessionStarted = true;
              rememberStartedApp();
              // The setting that the start request has no room for, for this start (sendNextStreamOptions())
              sendNextStreamOptions(videoQos);
              // A video format that the TV rejected, the codec that the host provided instead of the selected one and
              // the ports named for the termination of an earlier stream don't belong to this one (messages.js)
              streamCodecFallback = '';
              terminationBlockedPorts = '';
              rejectedVideoTrack = null;
              sendMessage('startRequest', [
                host.address, host.httpPort, streamWidth, streamHeight, frameRate, bitrate.toString(), rikey, rikeyid.toString(),
                host.appVersion, host.gfeVersion, sessionUrl, codecModes,
                framePacing, optimizeGames, rumbleFeedback, mouseEmulation, controllerMappings,
                audioBackend, audioConfig, audioSync, audioJitter, playHostAudio, decryptHostAudio, videoCodec, hdrMode, fullRange,
                gameMode, disableWarnings, getPerformanceStatsLevel(), refFrameInvalidation, hdrMetadata, controllerType,
                surroundQuality, audioQos
              ]).catch(function(failedStartRequest) {
                endLaunchAfterFailedStartRequest(launchId, failedStartRequest);
              });
              if (isRestart) {
                startWebAudio();
              }
            });
          }, function(failedResumeApp) {
            stopResumeLimit();
            // The request may have reached the host before it failed (e.g. when the connection broke during it) or was
            // canceled (cancelStreamStartRequests() in messages.js), which the TV can't tell from the error, so the host
            // may hold this start as well; one that was dropped before it left the TV can't
            if (failedResumeApp !== STREAM_START_REQUEST_DROPPED) {
              rememberHeldHostStart(host, performance.now(), failedResumeApp === STREAM_START_REQUEST_CANCELLED ? 'its resume request was cancelled' : 'its resume request failed');
            }
            if (launchId !== streamLaunchId) {
              return;
            }
            console.error('%c[index.js, startGame]', 'color: green;', 'Error: Failed to resume app with id: ' + appID + '\n Returned error was: ' + failedResumeApp + '!');
            stopHeartbeatOfFailedStart('the resume request failed');
            if (!isRestart) {
              closeStartAudio();
            }
            snackbarLog('Failed to resume %1$s', appToStart.title);
            showApps(host).then(() => {
              // Scroll to the current game row
              Navigation.switch();
              // Switch to Apps view
              Navigation.change(Views.Apps);
            }, logFailedAppList);
            return;
          });
        }

        // The start ends with a message if the host doesn't answer within STREAM_START_REQUEST_TIMEOUT_MS
        var stopLaunchLimit = limitStreamStartRequest(host, launchId, false, appToStart.title);
        // If the user wants to launch the app, then we start launching it
        host.launchApp(
          appID, // App ID
          streamWidth + 'x' + streamHeight + 'x' + frameRate, // Resolution and frame rate
          optimizeGames, // Optimize game settings (SOPS)
          rikey, rikeyid, // Remote input key and key ID
          hdrMode, // Auto HDR video streaming
          playHostAudio, // Play audio on host and client device
          getSurroundAudioInfo(audioConfig), // Surround channel mask << 16 | Surround channel count
          gamepadMask, // Connect gamepad mask
          continuousAudio // Audio packets also during silence
        ).then(function(launchResult) {
          stopLaunchLimit();
          if (launchId !== streamLaunchId) {
            console.log('%c[index.js, startGame]', 'color: green;', 'Ignoring the reply to a cancelled launch request.');
            rememberCancelledStartAnswer(host, launchResult);
            return;
          }
          // An answer that isn't one of a host ended nowhere before 2.3.2 (readStreamStartAnswer())
          var answer = readStreamStartAnswer(launchResult);
          if (answer.problem) {
            endStreamStartWithInvalidAnswer(host, false, appToStart.title, answer.problem);
            return;
          }
          var status_code = answer.statusCode;
          var status_message = answer.statusMessage;
          if (status_code != 200) {
            if (status_code == 4294967295 && status_message == 'Invalid') {
              // Special case handling an audio capture error which GFE doesn't provide any useful status message
              status_code = 418;
              status_message = t('Audio capture device is missing. Please reinstall the audio drivers.');
            }
            $('#loadingSpinnerMessage').text('');
            endLaunchWithAnswer(host, status_code, status_message);
            return;
          }
          // The host holds this start from now on until its stream connects (rememberHeldHostStart())
          streamLaunchAnsweredAt = performance.now();
          var sessionUrl = answer.sessionUrl;
          // Start stream request with the codec modes from the encoder probe of this launch request
          prepareStreamStart(host).then(function(codecModes) {
            if (launchId !== streamLaunchId) {
              console.log('%c[index.js, startGame]', 'color: green;', 'Not starting the stream of a cancelled launch request.');
              return;
            }
            wasmSessionStarted = true;
            rememberStartedApp();
            // The setting that the start request has no room for, for this start (sendNextStreamOptions())
            sendNextStreamOptions(videoQos);
            // A video format that the TV rejected, the codec that the host provided instead of the selected one and
            // the ports named for the termination of an earlier stream don't belong to this one (messages.js)
            streamCodecFallback = '';
            terminationBlockedPorts = '';
            rejectedVideoTrack = null;
            sendMessage('startRequest', [
              host.address, host.httpPort, streamWidth, streamHeight, frameRate, bitrate.toString(), rikey, rikeyid.toString(),
              host.appVersion, host.gfeVersion, sessionUrl, codecModes,
              framePacing, optimizeGames, rumbleFeedback, mouseEmulation, controllerMappings,
              audioBackend, audioConfig, audioSync, audioJitter, playHostAudio, decryptHostAudio, videoCodec, hdrMode, fullRange,
              gameMode, disableWarnings, getPerformanceStatsLevel(), refFrameInvalidation, hdrMetadata, controllerType,
              surroundQuality, audioQos
            ]).catch(function(failedStartRequest) {
              endLaunchAfterFailedStartRequest(launchId, failedStartRequest);
            });
            if (isRestart) {
              startWebAudio();
            }
          });
        }, function(failedLaunchApp) {
          stopLaunchLimit();
          // The request may have reached the host before it failed (e.g. when the connection broke during it) or was
          // canceled (cancelStreamStartRequests() in messages.js), which the TV can't tell from the error, so the host may
          // hold this start as well; one that was dropped before it left the TV can't
          if (failedLaunchApp !== STREAM_START_REQUEST_DROPPED) {
            rememberHeldHostStart(host, performance.now(), failedLaunchApp === STREAM_START_REQUEST_CANCELLED ? 'its launch request was cancelled' : 'its launch request failed');
          }
          if (launchId !== streamLaunchId) {
            return;
          }
          console.error('%c[index.js, startGame]', 'color: green;', 'Error: Failed to launch app with id: ' + appID + '\n Returned error was: ' + failedLaunchApp + '!');
          stopHeartbeatOfFailedStart('the launch request failed');
          if (!isRestart) {
            closeStartAudio();
          }
          snackbarLog('Failed to launch %1$s', appToStart.title);
          showApps(host).then(() => {
            // Scroll to the current game row
            Navigation.switch();
            // Switch to Apps view
            Navigation.change(Views.Apps);
          }, logFailedAppList);
          return;
        });
      });
    }, function(failedAppList) {
      console.error('%c[index.js, startGame]', 'color: green;', 'Error: Failed to read the app list of ' + host.hostname + ' for app ' + appID + '! Returned error was: ' + failedAppList + '!');
      endWithoutAppList(failedAppList);
    });
  }, function(failedRefreshInfo) {
    console.error('%c[index.js, startGame]', 'color: green;', 'Error: Failed to refresh server info! Returned error was: ' + failedRefreshInfo + ' and failed server was: ' + '\n', host, '\n' + host.toString()); // Logging both object (for console) and toString-ed object (for text logs)
    endPcPowerSessionStart(launchId);
    if (launchId !== streamLaunchId) {
      return;
    }
    // The launch screen of a start once more still shows
    if (isRestart) {
      endStreamRestart(restartKind, 'the server info of the host could not be refreshed', restartChange);
      return;
    }
    // The app list still shows, where OK otherwise seemed to do nothing, e.g. for a PC that went to sleep meanwhile, or
    // one that no longer accepts this TV
    if (failedRefreshInfo === HOST_REFUSED_TV_ERROR) {
      snackbarHostRefusedTv(host);
    } else {
      snackbarLogLong('Failed to connect to %1$s. Make sure that Sunshine (or another GameStream host) is running on the PC.', host.hostname || t('the PC'));
    }
    // Close the audio scheduler that the key press opened for this start, which would otherwise keep running in the menus
    closeStartAudio();
  });
}

// Log an app list that failed to show (showApps() shows the failure on the screen itself), instead of leaving the
// rejection unhandled
function logFailedAppList(failedAppList) {
  console.warn('%c[index.js, showApps]', 'color: green;', 'Warning: The app list failed to show: ' + failedAppList);
}

// How long a stream that ended at its start waits before it starts once more (retryStreamStart()), so that the failed
// connection is closed on both sides first, as in StreamLight
var STREAM_RETRY_DELAY_MS = 1500;
// The ports of the host PC that the termination of the stream without video named, for the message of a failed retry
var noVideoRetryBlockedPorts = '';

// Start a stream once more, without a word, when its start failed in a way that a second start usually gets past
// (called by handleMessage() in messages.js with the kind of restart):
// - STREAM_RESTART_NO_VIDEO: no video arrived from the host at its start (ML_ERROR_NO_VIDEO_TRAFFIC, error -100). A host
//   can be too slow for the first start, e.g. when it switches its display to 4K HDR or to a virtual display, and the
//   app usually runs by the second one. blockedPorts are the ports of the host PC that the termination named, for the
//   message of a retry that fails as well. The idea comes from StreamLight (FoggyBytes/StreamLight,
//   app/gui/StreamSegue.qml), which retries the same way.
// - STREAM_RESTART_HELD_START: the host answered the RTSP handshake with the key of another start
//   (ML_ERROR_RTSP_DECRYPT_FAILED, error -300, of the local patch of moonlight-common-c), which Sunshine does while it
//   still holds an earlier start, e.g. one that this TV cancelled or one of another device, after it dropped this one.
//   The stream that ended never connected, so the start once more waits for its hold, from the answer to its request on
//   (waitForHeldHostStart()), which also covers the earlier start, as long as the host keeps it for its default time.
// The launch screen shows meanwhile, where RED, RETURN and B cancel the start as usual (cancelStreamLaunch()). Each
// kind only once per launch, so that a port that is really blocked shows its message about 10 seconds later, and never
// while Moonlight is in the background or after the user ended the stream (which ends it without error). Returns
// whether the retry takes over the end of the stream.
function retryStreamStart(restartKind, blockedPorts) {
  var host = streamLaunchHost;
  var appID = streamLaunchAppId;
  if (streamRetried[restartKind] || !host || appID === null || document.visibilityState !== 'visible' || isStreamStoppedInBackground) {
    return false;
  }
  streamRetried[restartKind] = true;
  if (restartKind === STREAM_RESTART_NO_VIDEO) {
    noVideoRetryBlockedPorts = blockedPorts || '';
  }
  var launchId = streamLaunchId;
  if (restartKind === STREAM_RESTART_HELD_START) {
    console.warn('%c[index.js, retryStreamStart]', 'color: green;', 'Warning: ' + host.hostname + ' answered the RTSP handshake with the key of another start, which it still holds, starting the stream once more once it released that start.');
  } else {
    console.warn('%c[index.js, retryStreamStart]', 'color: green;', 'Warning: No video arrived from the host at the start of the stream, starting it once more in ' + STREAM_RETRY_DELAY_MS + ' ms.');
  }
  // Back to the launch screen: the stream view stays, the video goes, and the stream counts as starting again
  isInGame = true;
  $('#connection-warnings, #performance-stats').text('');
  $('#wasm_module').css('display', 'none');
  $('body').css('backgroundColor', '');
  $('#loadingSpinner').css('display', 'inline-block');
  $('#loadingSpinnerMessage').text(t('Starting %1$s...', streamLaunchAppTitle));
  // B cancels from now on, as the hint of the launch screen says: a stream that connected stopped the polling
  watchGamepadsOfLaunchScreen();
  setTimeout(function() {
    // Cancelled meanwhile with RED, or since Moonlight went to the background (endStreamInBackground())
    if (launchId !== streamLaunchId || isInGame !== true) {
      return;
    }
    console.log('%c[index.js, retryStreamStart]', 'color: green;', 'Starting app ' + appID + ' once more.');
    startGame(host, appID, restartKind);
  }, STREAM_RETRY_DELAY_MS);
  return true;
}

// End a start once more that couldn't start the stream, back to the app list: a retry like the stream that it retried,
// after no video with the message about the ports of the host PC and after a held start with its message, and a
// reconnect with new settings with a message of its own, which names the bitrate when only the bitrate changed
// (restartChange, see restartStreamWithSettings())
function endStreamRestart(restartKind, reason, restartChange) {
  console.warn('%c[index.js, endStreamRestart]', 'color: green;', 'Warning: The stream can\'t be started once more: ' + reason + '.');
  streamLaunchId++;
  isInGame = false;
  wasmSessionStarted = false;
  leaveStreamView(streamLaunchHost || api);
  if (restartKind === STREAM_RESTART_SETTINGS) {
    if (restartChange && restartChange.surroundQuality === undefined) {
      snackbarLogLong('Unable to resume %1$s with the new bitrate. Start it again from the app list.', streamLaunchAppTitle);
    } else {
      snackbarLogLong('Unable to resume %1$s with the new settings. Start it again from the app list.', streamLaunchAppTitle);
    }
  } else if (restartKind === STREAM_RESTART_HELD_START) {
    showHeldStartMessage();
  } else {
    showNoVideoMessage(noVideoRetryBlockedPorts);
  }
}

// How long after its answer to a launch or resume request a host may still hold that start for this TV. Sunshine keeps
// the launch session of the request, with the key of its stream, until the control stream of the stream connects or
// ping_timeout runs out, 10 seconds by default (src/stream.cpp, src/rtsp.cpp and src/config.cpp of Sunshine). It holds
// only one: the session of another launch or resume request meanwhile is dropped without a word, while the request is
// still answered with success, and the RTSP handshake of its stream then fails, since the host checks it with the key of
// the start it holds ('Failed to verify RTSP message tag' in the log of Sunshine, ML_ERROR_RTSP_DECRYPT_FAILED on the
// TV). A cancelled start doesn't release it either. The hold counts from the arrival of the answer, which comes after the
// session, and one second more is a margin. A host with a larger ping_timeout holds a start longer, which the start
// once more after such a failed handshake covers in part (retryStreamStart()).
var HOST_START_HOLD_MS = 11000;

// Remember that the host may still hold a start of this TV that won't connect, from since (performance.now() of the
// answer of the host, or of the failure of the request) for HOST_START_HOLD_MS, so that the next start to this host
// waits until then (waitForHeldHostStart()): when the host accepted a start that was cancelled meanwhile
// (rememberCancelledStartAnswer()), when a start is cancelled after the host accepted it (cancelStreamLaunch()), when the
// stream of a start ended before its control stream connected (handleMessage() in messages.js) and when a launch or
// resume request failed on the TV. Not for a stream whose control stream connected ('ControlStreamConnected' in
// messages.js), which released its start on the host, even if the stream ended before 'Connection Established', so
// that the reconnects of the Stream Menu, the retry after no video and a start after RED during the setup of the video
// stream don't wait. why says what happened, for the log.
function rememberHeldHostStart(host, since, why) {
  if (!host || !host.serverUid) {
    return;
  }
  var until = since + HOST_START_HOLD_MS;
  if ((heldHostStartUntil[host.serverUid] || 0) >= until) {
    return;
  }
  heldHostStartUntil[host.serverUid] = until;
  console.log('%c[index.js, rememberHeldHostStart]', 'color: green;', host.hostname + ' may hold a start of this TV for ' + Math.max(0, Math.round(until - performance.now())) + ' ms more: ' + why + '.');
}

// Remember the hold of a start whose launch or resume request the host answered after the start was cancelled: a host
// that accepted the request (status 200) started it all the same, since the TV can't call it back
function rememberCancelledStartAnswer(host, launchResult) {
  var statusCode = '';
  try {
    statusCode = $($.parseXML(String(launchResult))).find('root').attr('status_code');
  } catch (error) {
    // An answer that isn't XML is no session
  }
  if (statusCode == 200) {
    rememberHeldHostStart(host, performance.now(), 'it accepted a start that was cancelled');
  }
}

// The error codes of the end of a stream that only come once its control stream connected, which released the start
// on the host: those of the video stream and the control stream of moonlight-common-c (ML_ERROR_NO_VIDEO_TRAFFIC to
// ML_ERROR_FRAME_CONVERSION), whose threads run only after the control stream connected, and those of the video player
// of the module (ERROR_VIDEO_SETUP_FAILED, ERROR_VIDEO_PLAYER_FAILED), whose setup comes after it as well
var CONNECTED_STREAM_END_CODES = [-100, -101, -102, -103, -104, -200, -201];

// The stream of the current start ended with errorCode (handleMessage() in messages.js): one whose start the host
// accepted and whose control stream never connected may still be held by the host, from the answer on.
// streamLaunchAnsweredAt is cleared once the control stream connects ('ControlStreamConnected', which comes before
// 'Connection Established'), and the codes of CONNECTED_STREAM_END_CODES tell the same, also if that message was
// ignored.
function rememberEndedStreamStart(errorCode) {
  if (streamLaunchAnsweredAt > 0 && CONNECTED_STREAM_END_CODES.indexOf(errorCode) < 0) {
    rememberHeldHostStart(streamLaunchHost, streamLaunchAnsweredAt, 'the stream of a start it accepted ended before its control stream connected');
  }
  streamLaunchAnsweredAt = 0;
}

// How many milliseconds the host may still hold a start of this TV (rememberHeldHostStart()), or 0
function getHeldHostStartMs(host) {
  var until = host && host.serverUid ? heldHostStartUntil[host.serverUid] || 0 : 0;
  return Math.max(0, until - performance.now());
}

// Wait until the hold of a start of this TV that the host may still have is over (rememberHeldHostStart()) before the
// launch or resume request of the start launchId goes out: the launch screen counts the seconds down, and RED cancels
// the start as usual (cancelStreamLaunch()). Resolves with whether the start goes on, at once when there is nothing to
// wait for.
function waitForHeldHostStart(host, launchId) {
  var waitMs = getHeldHostStartMs(host);
  if (waitMs <= 0) {
    return Promise.resolve(true);
  }
  console.warn('%c[index.js, waitForHeldHostStart]', 'color: green;', 'Warning: ' + host.hostname + ' may still hold an earlier start of this TV, which would make it drop this one, waiting ' + Math.round(waitMs) + ' ms before the start.');
  var message = $('#loadingSpinnerMessage').text();
  return new Promise(function(resolve) {
    var tick = function() {
      // Cancelled meanwhile with RED, or since Moonlight went to the background (endStreamInBackground())
      if (launchId !== streamLaunchId) {
        console.log('%c[index.js, waitForHeldHostStart]', 'color: green;', 'The start ended during the wait for ' + host.hostname + '.');
        resolve(false);
        return;
      }
      var leftMs = getHeldHostStartMs(host);
      if (leftMs <= 0) {
        console.log('%c[index.js, waitForHeldHostStart]', 'color: green;', 'The hold of the earlier start on ' + host.hostname + ' is over, starting.');
        $('#loadingSpinnerMessage').text(message);
        resolve(true);
        return;
      }
      $('#loadingSpinnerMessage').text(t('Waiting for the PC to release the previous start (%1$s s)...', Math.ceil(leftMs / 1000)));
      // Next when the number of seconds changes
      setTimeout(tick, (leftMs % 1000) || 1000);
    };
    tick();
  });
}

// How long the stream waits after it ended for new settings before it resumes the app (resumeStreamAfterSettingsChange()),
// so that the host has closed the session first. StreamLight (FoggyBytes/StreamLight, app/gui/StreamSegue.qml) resumes
// after 700 ms on a PC; the TV waits a little longer, like the retry after no video.
var SETTINGS_RESTART_DELAY_MS = 1000;

// What the launch screen says while the stream reconnects with new settings: the new bitrate when it changed (also with
// a new surround audio quality, which the menu showed next to it), otherwise only that it reconnects
function getStreamReconnectMessage(change) {
  return change.bitrateMbps !== undefined ? t('Reconnecting with %1$s Mbps...', change.bitrateMbps) : t('Reconnecting...');
}

// Reconnect the running stream with changed settings (the bitrate and the surround quality entries of the Stream Menu,
// menus.js): change holds the new bitrate in Mbps (bitrateMbps), the new surround audio quality (surroundQuality) or
// both, which the settings already hold. The stream ends without quitting the app on the PC, and
// resumeStreamAfterSettingsChange() resumes the app with the settings a moment later. Both go to the host and the module
// with the start of a stream, so this works with every host, and changes that wait together reconnect once. The idea
// comes from StreamLight (FoggyBytes/StreamLight, app/gui/StreamSegue.qml), which reconnects for changed stream settings
// the same way. Returns whether the stream ends for it.
function restartStreamWithSettings(change) {
  if (isInGame !== true || !wasmSessionStarted || !streamLaunchHost || streamLaunchAppId === null) {
    return false;
  }
  console.log('%c[index.js, restartStreamWithSettings]', 'color: green;', 'Reconnecting the stream with' +
    (change.bitrateMbps !== undefined ? ' a bitrate of ' + change.bitrateMbps + ' Mbps' : '') +
    (change.bitrateMbps !== undefined && change.surroundQuality !== undefined ? ' and' : '') +
    (change.surroundQuality !== undefined ? ' the surround audio quality ' + change.surroundQuality : '') + '.');
  pendingStreamRestart = change;
  quitAppAfterStream = false;
  // A power command that stopped before Enter (e.g. its text was refused) doesn't explain this end, which reconnects.
  // One that was sent stays, and its end goes to the PC list instead (cancelPcPowerCommand() in menus.js): the Stream
  // Menu doesn't open after Enter, so that a reconnect can't come then.
  if (typeof cancelPcPowerCommand === 'function') {
    cancelPcPowerCommand('dropped for a reconnect with new settings');
  }
  closeStreamMenu(false);
  // The module ends the stream and reports it with 'streamTerminated: 0' (handleMessage() in messages.js)
  Module.stopStream();
  return true;
}

// Resume the app with the new settings once the stream ended for restartStreamWithSettings() (called by handleMessage()
// in messages.js with the error code of the end of the stream): the launch screen shows meanwhile, with what changed,
// where RED, RETURN and B cancel as usual (cancelStreamLaunch()). Not when the stream ended for another reason, or
// while Moonlight is in the background. Returns whether the reconnect takes over the end of the stream.
function resumeStreamAfterSettingsChange(errorCode) {
  var change = pendingStreamRestart;
  pendingStreamRestart = null;
  var host = streamLaunchHost;
  var appID = streamLaunchAppId;
  if (!change || errorCode !== 0 || !host || appID === null || document.visibilityState !== 'visible' || isStreamStoppedInBackground) {
    return false;
  }
  var launchId = streamLaunchId;
  console.log('%c[index.js, resumeStreamAfterSettingsChange]', 'color: green;', 'Resuming app ' + appID + ' with the new settings in ' + SETTINGS_RESTART_DELAY_MS + ' ms.');
  // Back to the launch screen: the stream view stays, the video goes, and the stream counts as starting again
  isInGame = true;
  $('#connection-warnings, #performance-stats').text('');
  $('#wasm_module').css('display', 'none');
  $('body').css('backgroundColor', '');
  $('#loadingSpinner').css('display', 'inline-block');
  $('#loadingSpinnerMessage').text(getStreamReconnectMessage(change));
  // B cancels from now on, as the hint of the launch screen says (the close of the Stream Menu stopped the polling)
  watchGamepadsOfLaunchScreen();
  setTimeout(function() {
    // Cancelled meanwhile with RED, or since Moonlight went to the background (endStreamInBackground())
    if (launchId !== streamLaunchId || isInGame !== true) {
      return;
    }
    startGame(host, appID, STREAM_RESTART_SETTINGS, change);
  }, SETTINGS_RESTART_DELAY_MS);
  return true;
}

// How long the launch or resume request of a start that was cancelled may still run before the module cancels it
// (cancelStreamStartRequests() in messages.js), in milliseconds: an answer within it still tells whether the host took
// the start (rememberCancelledStartAnswer()), and a host that holds the request no longer holds the return to the app
// list for longer than this
var STREAM_START_REQUEST_CANCEL_GRACE_MS = 3000;

// Cancel a stream that is still starting, i.e. whose start request hasn't reached the WASM module yet, and return to
// the app list (RED, RETURN on the launch screen, the background, a failed start request). The host may still start the
// app, which the app list then shows as running, and its reply is ignored (see startGame). The launch or resume request
// that is in flight gets STREAM_START_REQUEST_CANCEL_GRACE_MS to answer; then the module cancels it, so that the refresh
// of the server info for the app list doesn't wait behind it: before 2.3.2 it waited for as long as the host held the
// request, on 'Loading Apps...'. One that hasn't left the TV yet never does.
function cancelStreamLaunch() {
  console.log('%c[index.js, cancelStreamLaunch]', 'color: green;', 'Cancelling the start of the stream.');
  // The host may already hold this start, which no request can call back (rememberHeldHostStart())
  if (streamLaunchAnsweredAt > 0) {
    rememberHeldHostStart(streamLaunchHost, streamLaunchAnsweredAt, 'a start it accepted was cancelled');
  }
  streamLaunchAnsweredAt = 0;
  streamLaunchId++;
  isInGame = false;
  wasmSessionStarted = false;
  // A session of the menu of a PC that is cancelled shuts nothing down
  if (typeof streamPcPower !== 'undefined') {
    streamPcPower = null;
  }
  if (typeof cancelStreamStartRequests === 'function') {
    cancelStreamStartRequests(STREAM_START_REQUEST_CANCEL_GRACE_MS);
  }
  leaveStreamView(streamLaunchHost || api);
}

// End a launch whose start request the WASM module didn't take, and return to the app list with a message: the call
// threw (Embind throws for an argument of the wrong type or a wrong number of arguments, e.g. after a change of only one
// side of the call) or its promise was rejected. No stream started, so none ever ends: without this the launch screen
// stayed for good, and only RED left it. The error goes to the console, and so to the diagnostic log, which the
// message points to. The host accepted the launch or resume request before, so it may hold this start, which
// cancelStreamLaunch() remembers. Not when the launch is no longer the current one, e.g. after RED.
function endLaunchAfterFailedStartRequest(launchId, error) {
  console.error('%c[index.js, startGame]', 'color: green;', 'Error: The start request to the WASM module failed, so no stream started. Returned error was:', error);
  if (launchId !== streamLaunchId || isInGame !== true) {
    console.log('%c[index.js, startGame]', 'color: green;', 'The launch of the failed start request is over already.');
    return;
  }
  cancelStreamLaunch();
  snackbarLogLong('Unable to start the stream. The reason is in the diagnostic log (Settings, About).');
}

// Everything that a stream waits for once the host accepted the launch or resume request, before the start request goes
// to the module: the codec modes of the host and the threads of the module. Both waits run at the same time and are
// bounded, so the stream starts after the longer of the two at the latest. The promise gives the codec modes and never
// rejects.
function prepareStreamStart(host) {
  var threads = waitForThreadPool();
  return refreshCodecModesBeforeStream(host).then(function(codecModes) {
    return threads.then(function() {
      return codecModes;
    });
  });
}

// Load the threads of the module that only a stream needs, once the hosts show. Each thread is a web worker that has to
// load and run the whole script of the module first. Up to 2.3.11 the module started with all THREAD_POOL_SIZE of them,
// so the hosts showed only once the last one was ready. Now it starts with two (PTHREAD_POOL_SIZE in CMakeLists.txt),
// one for the requests to the hosts and a spare one, and this function loads the others, a few at a time. A stream
// starts once they are all there (waitForThreadPool()). Every call gets the same promise, so the threads are loaded
// only once: it tells whether all of them are there, and never rejects.
function fillThreadPool() {
  if (threadPoolFill !== null) {
    return threadPoolFill;
  }
  threadPoolFill = new Promise(function(resolve) {
    // A module without threads has nothing to load, e.g. the one of the browser tests
    if (typeof PThread === 'undefined') {
      resolve(true);
      return;
    }
    var startTime = performance.now();
    var missing = THREAD_POOL_SIZE - PThread.unusedWorkers.length - PThread.runningWorkers.length;
    var loading = 0;
    var isComplete = true;
    var loadNext = function() {
      if (missing > 0) {
        var worker = null;
        missing--;
        loading++;
        try {
          PThread.allocateUnusedWorkers(1, function() {
            PThread.unusedWorkers.push(worker);
            loading--;
            loadNext();
          });
          // The runtime lists the new worker as free at once, and a new thread takes the last one of that list. Take it
          // off the list until it is loaded, so that no thread gets a worker that can't run it yet.
          worker = PThread.unusedWorkers.pop();
          return;
        } catch (error) {
          console.warn('%c[index.js, fillThreadPool]', 'color: green;', 'Warning: Failed to load the threads of the module, so a stream creates the missing ones itself! Returned error was: ' + error);
          missing = 0;
          loading--;
          isComplete = false;
        }
      }
      if (loading === 0) {
        if (isComplete) {
          console.log('%c[index.js, fillThreadPool]', 'color: green;', 'All ' + THREAD_POOL_SIZE + ' threads of the module are loaded, ' + Math.round(performance.now() - startTime) + ' ms after the hosts showed.');
        }
        resolve(isComplete);
      }
    };
    if (missing <= 0) {
      resolve(true);
      return;
    }
    for (var i = Math.min(THREAD_POOL_PARALLEL_LOADS, missing); i > 0; i--) {
      loadNext();
    }
  });
  return threadPoolFill;
}

// Wait until the threads that a stream needs are loaded. Usually they are there long before the host answered the
// launch request. A stream that started earlier would run on workers that are still loading, for which they need the
// main thread. The next stream waits on the main thread for the threads of the one before (BeginStart() in
// wasm/stream_threads.hpp), so the app could hang for good. The wait is bounded: when a worker never answers, the stream
// starts with the ones that are there, and the runtime loads another one for each thread that finds none. The promise
// never rejects.
function waitForThreadPool() {
  var waitStartTime = performance.now();
  var timeout = new Promise(function(resolve) {
    setTimeout(function() { resolve(null); }, THREAD_POOL_WAIT_TIMEOUT_MS);
  });
  return Promise.race([fillThreadPool(), timeout]).then(function(isComplete) {
    var waitTime = Math.round(performance.now() - waitStartTime);
    if (isComplete === null) {
      console.warn('%c[index.js, waitForThreadPool]', 'color: green;', 'Warning: Only ' + (PThread.unusedWorkers.length + PThread.runningWorkers.length) + ' of ' + THREAD_POOL_SIZE + ' threads of the module are loaded after ' + waitTime + ' ms, so the stream starts without the others.');
    } else if (waitTime >= THREAD_POOL_LOGGED_WAIT_MS) {
      console.log('%c[index.js, waitForThreadPool]', 'color: green;', 'The start of the stream waited ' + waitTime + ' ms for the threads of the module.');
    }
  });
}

// Read the codec modes of the host again once it accepted the launch or resume request. Sunshine probes its encoders
// while it handles that request, so the modes from the earlier server info can be stale, e.g. when no display was
// attached at the earlier probe and the host reported no 10-bit modes. The refresh is bounded, so that a slow host
// can't hold up the stream start, and the earlier modes are used if it fails or takes too long.
function refreshCodecModesBeforeStream(host) {
  var previousModes = host.serverCodecModeSupport;
  var timeout = new Promise(function(resolve) {
    setTimeout(function() { resolve(false); }, CODEC_MODES_REFRESH_TIMEOUT_MS);
  });
  var refresh = host.refreshServerInfo().then(function() {
    return true;
  }, function(failedRefreshInfo) {
    console.warn('%c[index.js, refreshCodecModesBeforeStream]', 'color: green;', 'Warning: Failed to refresh the server info before the stream! Returned error was: ' + failedRefreshInfo);
    return false;
  });
  return Promise.race([refresh, timeout]).then(function(refreshed) {
    if (!refreshed) {
      console.warn('%c[index.js, refreshCodecModesBeforeStream]', 'color: green;', 'Warning: Using the earlier codec modes of the host: ' + previousModes);
      return previousModes;
    }
    console.log('%c[index.js, refreshCodecModesBeforeStream]', 'color: green;', 'Codec modes of the host for this stream: ' + host.serverCodecModeSupport);
    return host.serverCodecModeSupport;
  });
}

// Stop the running app title, refresh the server info, and then return to Apps grid. The callback gets whether the
// host quit the app. pressVisit, the visit of the app list at the press of a quit from the app list (appListVisitOf()),
// drops the list and the callback once the user left that list meanwhile, e.g. with RETURN to the PC list while the PC
// still closed the game; without it (the Stream Menu, a press while the list didn't show with the keys), the list shows
// in any case.
function stopGame(host, callbackFunction, pressVisit) {
  isInGame = false;

  if (!host.paired) {
    // A check while the app list showed found that the PC no longer accepts this TV (markRefusedByHost() of utils.js),
    // after which "Quit app on the PC" did nothing before 2.3.3
    snackbarHostRefusedTv(host);
    return;
  }

  // Show the app list once the quit is over, also when it couldn't start (the quit after a stream that the Stream Menu
  // ended waits for it on the loading screen), and pass to the callback whether the app is quit. A list that fails shows
  // why itself; its rejection is only logged (finally() alone passed it on, unhandled). refusalSaid: the quit said
  // already that the PC no longer accepts this TV, which a list that fails for that reason then doesn't say once more.
  var showAppsAfterQuit = function(quitSucceeded, refusalSaid) {
    if (pressVisit !== undefined && pressVisit !== null && !isAppListVisitShown(host, pressVisit)) {
      console.log('%c[index.js, stopGame]', 'color: green;', 'Not showing the app list of ' + host.hostname + ' again after the quit, since it no longer shows.');
      return;
    }
    showApps(host, { refusalSaid: refusalSaid === true }).catch(logFailedAppList).finally(() => {
      if (typeof(callbackFunction) === "function") callbackFunction(quitSucceeded);
    });
  };

  host.refreshServerInfo().then(function(ret) {
    // Nothing runs on the PC (any more), e.g. the app was quit there meanwhile
    if (!host.currentGame || host.currentGame == 0) {
      snackbarLog('No app is currently running.');
      showAppsAfterQuit(true);
      return;
    }
    // The app that runs is quit also when the app list doesn't have it or can't be read (findHostApp()): /cancel quits
    // whatever runs on the PC, and the title only names it in the messages
    var quit = function(runningApp) {
      var appTitle = runningApp ? runningApp.title : '';
      if (appTitle) {
        snackbarLog('Quitting %1$s...', appTitle);
      } else {
        snackbarLog('Quitting the app on %1$s...', host.hostname);
      }
      // quitApp() refreshes the server info once the host answered and fails while the host still runs the app
      host.quitApp().then(function(ret2) {
        if (appTitle) {
          snackbarLog('Successfully quit %1$s', appTitle);
        } else {
          snackbarLog('Successfully quit the app on %1$s', host.hostname);
        }
        // Refresh to show no app is currently running
        showAppsAfterQuit(true);
      }, function(failedQuitApp) {
        console.error('%c[index.js, stopGame]', 'color: green;', 'Error: Failed to quit app! Returned error was: ' + failedQuitApp + '!');
        var refusalSaid = failedQuitApp === HOST_REFUSED_TV_ERROR;
        if (refusalSaid) {
          // The refresh after /cancel: the PC no longer accepts this TV
          snackbarHostRefusedTv(host);
        } else if (failedQuitApp === QUIT_APP_STILL_RUNNING_ERROR) {
          if (appTitle) {
            snackbarLogLong('%1$s is still running on %2$s, probably because another device started it. Quit it on that device or on the PC.', appTitle, host.hostname);
          } else {
            snackbarLogLong('The app is still running on %1$s, probably because another device started it. Quit it on that device or on the PC.', host.hostname);
          }
        } else if (appTitle) {
          snackbarLogLong('Unable to quit %1$s. Check the connection to %2$s and try again.', appTitle, host.hostname);
        } else {
          snackbarLogLong('Unable to quit the app. Check the connection to %1$s and try again.', host.hostname);
        }
        // Refresh to show the app that still runs
        showAppsAfterQuit(false, refusalSaid);
      });
    };
    findHostApp(host, host.currentGame).then(quit, function(failedGetApp) {
      console.error('%c[index.js, stopGame]', 'color: green;', 'Error: Failed to get app ID! Returned error was: ' + failedGetApp + '!');
      // The quit doesn't need the list: it names the PC instead of the app
      quit(null);
    });
  }, function(failedRefreshInfo) {
    console.error('%c[index.js, stopGame]', 'color: green;', 'Error: Failed to refresh server info! Returned error was: ' + failedRefreshInfo + '!');
    var refusalSaid = failedRefreshInfo === HOST_REFUSED_TV_ERROR;
    if (refusalSaid) {
      snackbarHostRefusedTv(host);
    } else {
      snackbarLogLong('Unable to quit the app. Check the connection to %1$s and try again.', host.hostname);
    }
    showAppsAfterQuit(false, refusalSaid);
  });
}

// Send the Escape key using the keyboard event to the host
function sendEscapeKeyToHost() {
  Module.sendKeyboardEvent(0x80 << 8 | 0x1B, 0x03, 0); // Key down
  Module.sendKeyboardEvent(0x80 << 8 | 0x1B, 0x04, 0); // Key up
}

// Whether a key event comes from a key of a PC keyboard, which the stream sends to the PC: a Windows virtual-key code
// from 1 to 0xFF, as IsPcKeyCode() of wasm/input.cpp. The keys that only a TV has (RETURN, the color keys, CH+ and CH-,
// Source, ...) never reach the PC.
function isPcKeyEvent(e) {
  return e.keyCode > 0 && e.keyCode <= 0xFF;
}

// The keys whose keydown is no user gesture for the browser, by their key name: Esc and the modifier keys (Chromium
// counts neither as one). The pointer lock needs a user gesture, so the browser refuses it to them ('A user gesture is
// required to request Pointer Lock.', and the module logs 'Error locking mouse').
const NO_GESTURE_KEYS = ['Escape', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock',
  'Fn', 'FnLock', 'Hyper', 'Super', 'Symbol', 'SymbolLock'];

// Whether the keydown of a key can take the pointer lock of a stream (initSpecialKeys()): every key but Esc and the
// modifier keys
function canKeyLockPointer(e) {
  return NO_GESTURE_KEYS.indexOf(e.key) < 0;
}

let indexedDB = null;
const dbVersion = 1.0;
let db = null;
const dbName = 'GameStreamingDB';
const storeName = 'GameStreamingStore';

// Based on example from https://hacks.mozilla.org/2012/02/storing-images-and-files-in-indexeddb/
function createObjectStore(dataBase) {
  if (!dataBase.objectStoreNames.contains(storeName)) {
    dataBase.createObjectStore(storeName);
  }
}

// Whether the database can't be opened at this start (openIndexDB()), so that every read fails at once
var isIndexedDbFailed = false;
// Whether this start asked for persistent storage already (requestPersistentStorage())
var isPersistentStorageAsked = false;

// Ask once per start that the browser of the TV never clears the storage of the app (the pairing, the hosts and the
// settings) under storage pressure, and log the answer. Up to 2.3.4 the app only logged whether it was persistent.
// res/config.xml asks for unlimited storage as well. Nothing waits for the answer.
function requestPersistentStorage() {
  if (isPersistentStorageAsked) {
    return;
  }
  isPersistentStorageAsked = true;
  if (!navigator.storage || !navigator.storage.persist || !navigator.storage.persisted) {
    console.warn('%c[index.js, requestPersistentStorage]', 'color: green;', 'Warning: Persistent storage is not available!');
    return;
  }
  navigator.storage.persisted().then(function(persistent) {
    if (persistent) {
      console.log('%c[index.js, requestPersistentStorage]', 'color: green;', 'Storage will not be cleared except by explicit user action.');
      return;
    }
    return navigator.storage.persist().then(function(granted) {
      console.log('%c[index.js, requestPersistentStorage]', 'color: green;', granted ? 'Persistent storage granted: the storage will not be cleared except by explicit user action.' :
        'Persistent storage not granted: the storage may be cleared by the browser under storage pressure.');
    });
  }).catch(function(error) {
    console.warn('%c[index.js, requestPersistentStorage]', 'color: green;', 'Warning: Failed to ask for persistent storage: ' + error);
  });
}

function openIndexDB(callback) {
  if (db) {
    // Database already opened
    callback();
    return;
  }
  // The database couldn't be opened at this start: call back at once without it, so that a read fails (getData()
  // reports a read error) instead of waiting for good
  if (isIndexedDbFailed) {
    setTimeout(callback, 0);
    return;
  }

  console.log('%c[index.js, openIndexDB]', 'color: green;', 'Opening IndexedDB...');
  requestPersistentStorage();

  if (!indexedDB) {
    indexedDB = self.indexedDB || self.webkitIndexedDB || self.mozIndexedDB || self.OIndexedDB || self.msIndexedDB;
  }

  // The callback runs once: also without the database after an error, so that the start shows why it can't go on
  // (loadHTTPCertsCb()) instead of 'Loading Moonlight...' for good
  let isCalledBack = false;
  const fail = function(why) {
    console.error('%c[index.js, openIndexDB]', 'color: green;', 'Error: Cannot create or access the IndexedDB database: ' + why);
    isIndexedDbFailed = true;
    if (!isCalledBack) {
      isCalledBack = true;
      callback();
    }
  };

  // Create/open database
  let request;
  try {
    request = indexedDB.open(dbName, dbVersion);
  } catch (err) {
    setTimeout(function() {
      fail(err);
    }, 0);
    return;
  }

  request.onerror = function(e) {
    fail(request.error || e);
  };

  // Another connection with an older version keeps the database from opening (none exists on a TV)
  request.onblocked = function() {
    fail('the database is blocked by another connection');
  };

  request.onsuccess = function(e) {
    if (isCalledBack) {
      // Opened after all, after an error was reported: later reads and writes use it
      db = request.result;
      return;
    }
    isCalledBack = true;
    console.log('%c[index.js, openIndexDB]', 'color: green;', 'Successfully created or accessed the IndexedDB database: ', e);
    db = request.result;

    db.onerror = function(e) {
      console.error('%c[index.js, openIndexDB]', 'color: green;', 'Error: Failed to create or access the IndexedDB database: ', e);
    };

    // Interim solution to create an objectStore
    if (db.setVersion && db.version != dbVersion) {
      const setVersion = db.setVersion(dbVersion);
      setVersion.onsuccess = function() {
        createObjectStore(db);
        callback();
      };
    } else {
      callback();
    }
  };

  request.onupgradeneeded = function(e) {
    createObjectStore(e.target.result);
  };
}

function callCb(key, value, callbackFunction, isReadFailed) {
  let obj = {};
  obj[key] = value;
  callbackFunction(obj, isReadFailed);
}

// Read the data at the key and pass it to the callback function as an object with the key, e.g. { bitrate: '80' }, with
// null for a key that isn't stored. A key that can't be read is passed as null too, with true as the second argument of
// the callback function, so that a caller which stores something in place of a missing value can leave the stored
// value as it is instead.
function getData(key, callbackFunction) {
  let isFinished = false;
  // Call the callback function only once, since a failed transaction reports both an error and an abort, and an
  // exception thrown by the callback function in the success handler also aborts the transaction
  const finish = function(value, isReadFailed) {
    if (!isFinished) {
      isFinished = true;
      callCb(key, value, callbackFunction, isReadFailed);
    }
  };
  let cb = function() {
    try {
      // Open a transaction to the database
      const transaction = db.transaction(storeName, 'readonly');
      const readRequest = transaction.objectStore(storeName).get(key);

      // Retrieve the data that was stored
      readRequest.onsuccess = function(e) {
        console.log('%c[index.js, getData]', 'color: green;', 'Reading data from DB key: ' + key + ' with value: ' + readRequest.result);
        let value = null;
        if (readRequest.result) {
          try {
            value = JSON.parse(readRequest.result);
          } catch (err) {
            console.error('%c[index.js, getData]', 'color: green;', 'Error: Unable to parse the data at the key: ' + key + ' from IndexedDB: ' + err);
            finish(null, true);
            return;
          }
        }
        finish(value, false);
      };

      transaction.onerror = function(e) {
        console.error('%c[index.js, getData]', 'color: green;', 'Error: Unable to read data at the key: ' + key + ' from IndexedDB: ' + e);
        finish(null, true);
      };

      transaction.onabort = function(e) {
        console.error('%c[index.js, getData]', 'color: green;', 'Error: Reading data at the key: ' + key + ' from IndexedDB was aborted: ' + e);
        finish(null, true);
      };
    } catch (err) {
      console.error('%c[index.js, getData]', 'color: green;', 'Error: Something went wrong while reading data at the key: ' + key + ' from IndexedDB: ' + err);
      // Call back asynchronously like IndexedDB does, since the callers expect it: e.g. the settings start to load during
      // the window load event, before the switches of the settings screen are set up
      setTimeout(function() {
        finish(null, true);
      }, 0);
    }
  };

  if (db) {
    cb();
  } else {
    openIndexDB(cb);
  }
}

// Store the data at the key and call the callback function once it is stored. A write that fails is logged, with the
// error of the transaction, and calls onFailure (if given) once with it: e.g. a full flash memory aborts the
// transaction with a QuotaExceededError, which fires only its abort event, which went unnoticed before 2.3.5.
function storeData(key, data, callbackFunction, onFailure) {
  let isFailed = false;
  const fail = function(error) {
    if (isFailed) {
      return;
    }
    isFailed = true;
    console.error('%c[index.js, storeData]', 'color: green;', 'Error: Unable to store data at the key: ' + key + ' in IndexedDB: ' + error);
    if (onFailure) {
      onFailure(error);
    }
  };
  let cb = function() {
    try {
      // Open a transaction to the database
      const transaction = db.transaction(storeName, 'readwrite');
      // Put the text into the database
      const put = transaction.objectStore(storeName).put(JSON.stringify(data), key);

      transaction.oncomplete = function(e) {
        console.log('%c[index.js, storeData]', 'color: green;', 'Storing data at key: ' + key + ' with data: ' + JSON.stringify(data));
        if (callbackFunction) {
          callbackFunction();
        }
      };

      // A failed request fires error and then abort; a transaction that the database aborts (e.g. QuotaExceededError)
      // fires abort only
      transaction.onerror = function(e) {
        fail(transaction.error || (e && e.target && e.target.error) || e);
      };
      transaction.onabort = function(e) {
        fail(transaction.error || 'the transaction was aborted');
      };
    } catch (err) {
      fail(err);
    }
  };

  if (db) {
    cb();
  } else {
    openIndexDB(cb);
  }
}

// Remove the data at the key, so that the setting gets its default again, like a setting that was never stored
function removeData(key, callbackFunction) {
  let cb = function() {
    try {
      // Open a transaction to the database
      const transaction = db.transaction(storeName, 'readwrite');
      // Delete the key from the database (nothing happens if it isn't stored)
      transaction.objectStore(storeName).delete(key);

      transaction.oncomplete = function(e) {
        console.log('%c[index.js, removeData]', 'color: green;', 'Removed data at key: ' + key);
        if (callbackFunction) {
          callbackFunction();
        }
      };

      transaction.onerror = function(e) {
        console.error('%c[index.js, removeData]', 'color: green;', 'Error: Unable to remove data from IndexedDB: ' + e);
      };
    } catch (err) {
      console.error('%c[index.js, removeData]', 'color: green;', 'Error: Something went wrong while removing data at the key: ' + key + ' from IndexedDB: ' + err);
    }
  };

  if (db) {
    cb();
  } else {
    openIndexDB(cb);
  }
}

// Read several keys in one transaction, so that their values are consistent with each other, and pass them to the
// callback function as an object with null for every key that isn't stored, or null if they can't be read
function getMultipleData(keys, callbackFunction) {
  let isFinished = false;
  // Call the callback function only once, since a failed transaction reports both an error and an abort
  const finish = function(values) {
    if (!isFinished) {
      isFinished = true;
      callbackFunction(values);
    }
  };
  let cb = function() {
    try {
      // Open a transaction to the database
      const transaction = db.transaction(storeName, 'readonly');
      const store = transaction.objectStore(storeName);
      const values = {};
      let isReadable = true;
      keys.forEach(function(key) {
        const readRequest = store.get(key);
        readRequest.onsuccess = function() {
          try {
            values[key] = readRequest.result ? JSON.parse(readRequest.result) : null;
          } catch (err) {
            console.error('%c[index.js, getMultipleData]', 'color: green;', 'Error: Unable to parse the data at the key: ' + key + ' from IndexedDB: ' + err);
            isReadable = false;
          }
        };
      });

      // Pass the values on once every key was read
      transaction.oncomplete = function() {
        console.log('%c[index.js, getMultipleData]', 'color: green;', 'Reading data from DB keys: ' + keys.join(', ') + ' with values: ' + JSON.stringify(values));
        finish(isReadable ? values : null);
      };

      transaction.onerror = function(e) {
        console.error('%c[index.js, getMultipleData]', 'color: green;', 'Error: Unable to read the keys: ' + keys.join(', ') + ' from IndexedDB: ' + e);
        finish(null);
      };

      transaction.onabort = function(e) {
        console.error('%c[index.js, getMultipleData]', 'color: green;', 'Error: Reading the keys: ' + keys.join(', ') + ' from IndexedDB was aborted: ' + e);
        finish(null);
      };
    } catch (err) {
      console.error('%c[index.js, getMultipleData]', 'color: green;', 'Error: Something went wrong while reading the keys: ' + keys.join(', ') + ' from IndexedDB: ' + err);
      finish(null);
    }
  };

  if (db) {
    cb();
  } else {
    openIndexDB(cb);
  }
}

// Store several keys in one transaction, so that either all of them are stored or none, and call the callback function
// once they are stored
function storeMultipleData(entries, callbackFunction) {
  let cb = function() {
    try {
      // Open a transaction to the database
      const transaction = db.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      // Put the text of every entry into the database
      Object.keys(entries).forEach(function(key) {
        store.put(JSON.stringify(entries[key]), key);
      });

      transaction.oncomplete = function(e) {
        console.log('%c[index.js, storeMultipleData]', 'color: green;', 'Storing data at keys: ' + Object.keys(entries).join(', ') + ' with data: ' + JSON.stringify(entries));
        if (callbackFunction) {
          callbackFunction();
        }
      };

      transaction.onerror = function(e) {
        console.error('%c[index.js, storeMultipleData]', 'color: green;', 'Error: Unable to store data in IndexedDB: ' + (transaction.error || e));
      };
      // A transaction that the database aborts (e.g. QuotaExceededError on a full flash memory) fires abort only
      transaction.onabort = function(e) {
        console.error('%c[index.js, storeMultipleData]', 'color: green;', 'Error: Storing the keys: ' + Object.keys(entries).join(', ') + ' in IndexedDB was aborted: ' + transaction.error);
      };
    } catch (err) {
      console.error('%c[index.js, storeMultipleData]', 'color: green;', 'Error: Something went wrong while storing data at the keys: ' + Object.keys(entries).join(', ') + ' in IndexedDB: ' + err);
    }
  };

  if (db) {
    cb();
  } else {
    openIndexDB(cb);
  }
}

// Storing data takes the data as an object, and shoves it into JSON to store.
// Unfortunately, objects with function instances (classes) are stripped of their function instances
// when converted to a raw object, so we cannot forget to revive the object after we load it.
function saveHosts() {
  storeData('hosts', hosts, null);
}

function savePreviewApps() {
  if (!_isSmartHubSupported) {
    return;
  }
  console.log('%c[index.js, savePreviewApps]', 'color: green;', 'Saving preview apps data: ' + JSON.stringify(_previewApps));
  storeData('previewApps', _previewApps, null);
}

function saveResolution() {
  var chosenResolution = $(this).data('value');
  // Re-selecting the current resolution changes nothing, so it must not reset the bitrate either
  if (String(chosenResolution) === String($('#selectResolution').data('value'))) {
    return;
  }
  $('#selectResolution').text($(this).text()).attr('data-value', chosenResolution).data('value', chosenResolution);
  console.log('%c[index.js, saveResolution]', 'color: green;', 'Saving resolution value: ' + chosenResolution);
  storeData('resolution', chosenResolution, null);

  // Update the bitrate value based on the selected resolution, unless it was picked by hand
  applyBitratePresets();
  // Trigger warning check after changing video resolution
  warnResolutionFramerate();
  warnH264();
}

function saveFramerate() {
  var chosenFramerate = $(this).data('value');
  // Re-selecting the current frame rate changes nothing, so it must not reset the bitrate either
  if (String(chosenFramerate) === String($('#selectFramerate').data('value'))) {
    return;
  }
  $('#selectFramerate').text($(this).text()).attr('data-value', chosenFramerate).data('value', chosenFramerate);
  console.log('%c[index.js, saveFramerate]', 'color: green;', 'Saving framerate value: ' + chosenFramerate);
  storeData('frameRate', chosenFramerate, null);

  // Update the bitrate value based on the selected frame rate, unless it was picked by hand
  applyBitratePresets();
  // Trigger warning check after changing video frame rate
  warnResolutionFramerate();
  warnH264();
}

// Show the text of a message key of the warning rules in tv_profile.js (VIDEO_WARNINGS). The texts are written out here,
// one per key, so that i18n-sync.js finds them for the locale files.
function showVideoWarning(messageKey) {
  switch (messageKey) {
    case VIDEO_WARNINGS.FPS_ABOVE_60_HZ:
      snackbarLogLong('Warning: Many Samsung TVs have 60 Hz panels, and Tizen apps often show only about 60 FPS, so frame rates above 60 FPS may not look smoother and cost more bitrate!');
      break;
    case VIDEO_WARNINGS.NEEDS_LEVEL_52:
      snackbarLogLong('Warning: This resolution and frame rate need a video decoder with HEVC or AV1 Level 5.2, which most Samsung TVs with a 120 Hz panel have. On other TVs the stream may fail to start!');
      break;
    case VIDEO_WARNINGS.EXCEEDS_LEVEL_52:
      snackbarLogLong('Warning: This resolution and frame rate exceed HEVC and AV1 Level 5.2, the highest decoder level that the app asks the TV for, so the stream may stutter or fail to start!');
      break;
    case VIDEO_WARNINGS.EXCEEDS_TESTED_DECODER:
      // The decoder of a tested model with a 120 Hz panel handled 4K at up to 120 FPS in the tests
      snackbarLogLong('Warning: The video decoder of the TV supports 4K up to 120 FPS, so higher frame rates at 4K may stutter or fail to start!');
      break;
    case VIDEO_WARNINGS.HIGH_RESOLUTION_FPS:
      snackbarLogLong('Warning: This resolution and frame rate may not perform well on lower-end devices or slower connections!');
      break;
    case VIDEO_WARNINGS.FPS_90_CADENCE:
      snackbarLogLong('Warning: 90 FPS does not divide a 60 or 120 Hz output evenly, so motion may be less smooth than at 60 or 120 FPS!');
      break;
    case VIDEO_WARNINGS.HDR_NOT_REPORTED:
      snackbarLogLong('Warning: This TV does not report HDR support, so an HDR stream may show washed-out colors or fail to start!');
      break;
    case VIDEO_WARNINGS.ETHERNET_BITRATE:
      snackbarLogLong('Warning: Samsung TVs usually have a 100 Mbps Ethernet port, so bitrates above %1$s Mbps can cause packet loss. Use 5 GHz Wi-Fi for higher bitrates!', ETHERNET_MAX_BITRATE);
      break;
    case VIDEO_WARNINGS.BITRATE_ABOVE_CAP:
      // Name the threshold of the warning, which lies above the decoder cap of the presets on the tested model
      // (getBitrateWarningMbps() in tv_profile.js)
      snackbarLogLong('Warning: Bitrates above %1$s Mbps exceed what is recommended for the video decoder of this TV and may cause playback interruptions and performance issues, please try with caution!', getBitrateWarningMbps(tvCapabilities));
      break;
    case VIDEO_WARNINGS.H264_RESOLUTION:
      snackbarLogLong('Warning: This TV may not decode H.264 at this resolution and frame rate, so use HEVC or AV1 for resolutions above 1080p!');
      break;
    case VIDEO_WARNINGS.H264_FRAME_RATE:
      snackbarLogLong('Warning: H.264 above 60 FPS may fail to start on Samsung TVs, so use HEVC or AV1 for higher frame rates!');
      break;
    default:
      console.warn('%c[index.js, showVideoWarning]', 'color: green;', 'Warning: No text for the message key: ' + messageKey);
      break;
  }
}

function warnResolutionFramerate() {
  var chosenResolution = String($('#selectResolution').data('value'));
  var chosenFramerate = parseInt($('#selectFramerate').data('value'), 10);

  // Video resolution and frame rate warning for what the TV can decode and show (resolutionFramerateWarningKey() in
  // tv_profile.js). It shows once per message, so a change to a selection with another message (e.g. from 4K at 120 FPS
  // to 1080p at 120 FPS on a TV without a tested profile) shows that one, and again after a selection without a warning.
  const warningKey = resolutionFramerateWarningKey(chosenResolution, chosenFramerate, tvCapabilities);
  if (warningKey && warningKey !== resFpsWarning) {
    showVideoWarning(warningKey);
  }
  // Remember the message key, or reset it once the selection needs no warning
  resFpsWarning = warningKey || false;

  // 90 FPS cadence hint, which has its own flag so that it also shows after a switch from 120 to 90 FPS
  const cadenceKey = framerateCadenceWarningKey(chosenFramerate);
  if (!fps90Warning && cadenceKey) {
    // The TV presents at 60 or 120 Hz, neither of which 90 FPS divides evenly
    showVideoWarning(cadenceKey);
    // Set flag for the 90 FPS cadence hint
    fps90Warning = true;
  } else if (fps90Warning && !cadenceKey) {
    // Reset the flag for the 90 FPS cadence hint once another frame rate is selected
    fps90Warning = false;
  }
}

function warnH264() {
  var chosenResolution = String($('#selectResolution').data('value'));
  var chosenFramerate = parseInt($('#selectFramerate').data('value'), 10);
  var chosenVideoCodec = $('#selectCodec').data('value');

  // H.264 warning, for H.264 above 60 FPS and for H.264 above 1080p that the TV may not decode (h264WarningKey() in
  // tv_profile.js). It shows once per message, so a change to a selection with another message (e.g. from 4K at 120 FPS
  // to 4K at 60 FPS) shows that one, and again after a selection without a warning (HEVC, AV1, or what the TV decodes).
  const warningKey = h264WarningKey(chosenVideoCodec, chosenResolution, chosenFramerate, tvCapabilities);
  if (warningKey && warningKey !== h264Warning) {
    showVideoWarning(warningKey);
  }
  // Remember the message key, or reset it once the selection needs no warning
  h264Warning = warningKey || false;
}

// Warn when HDR is switched on for a TV that doesn't report HDR support (hdrWarningKey() in tv_profile.js). It runs on
// every toggle of HDR with HEVC or AV1 and warns only while HDR is on, so it shows each time HDR is switched on.
function warnHdrMode() {
  const chosenHdrMode = $('#hdrModeSwitch').parent().hasClass('is-checked');
  const warningKey = hdrWarningKey(chosenHdrMode, tvCapabilities);
  if (warningKey) {
    showVideoWarning(warningKey);
  }
}

function saveBitrate() {
  var chosenBitrate = $('#bitrateSlider').val();
  $('#selectBitrate').html(chosenBitrate + ' Mbps');
  console.log('%c[index.js, saveBitrate]', 'color: green;', 'Saving bitrate value: ' + chosenBitrate);
  storeData('bitrate', chosenBitrate, null);

  // Trigger warning check after changing video bitrate
  warnBitrate();
}

// Store whether the bitrate presets follow the video settings, only when it changes, since every step of the
// bitrate slider would otherwise write to the database
function setAutoAdjustBitrate(enabled) {
  if (autoAdjustBitrate === enabled) {
    return;
  }
  autoAdjustBitrate = enabled;
  console.log('%c[index.js, setAutoAdjustBitrate]', 'color: green;', 'Saving auto adjust bitrate state: ' + enabled);
  storeData('autoAdjustBitrate', enabled, null);
}

// Apply the bitrate presets after the resolution or frame rate changed: the recommended bitrate for them on this TV and
// its network connection (presetBitrate() in tv_profile.js), which is already limited for the 100 Mbps Ethernet port
// and the decoder cap of the TV. A bitrate that was picked by hand is kept instead, like moonlight-qt does, until the
// optimal streaming settings or Restore Defaults let the bitrate follow the presets again.
function applyBitratePresets() {
  const preset = presetBitrate(String($('#selectResolution').data('value')), $('#selectFramerate').data('value').toString(),
    getActiveConnectionType(), tvCapabilities);
  if (!autoAdjustBitrate) {
    console.log('%c[index.js, applyBitratePresets]', 'color: green;', 'Keeping the bitrate of ' + $('#bitrateSlider').val() + ' Mbps instead of the preset of ' + preset + ' Mbps');
    // Explain once how to get the presets back, since nothing else changes on screen, and that the button also resets
    // the codec (e.g. AV1 to HEVC) and the other video settings
    if (!keptBitrateNotice) {
      snackbarLogLong('Keeping your bitrate of %1$s Mbps (recommended for these video settings: %2$s Mbps). The optimal settings button lets the bitrate follow the video settings again, but it also resets the codec and the other video settings.',
        $('#bitrateSlider').val(), preset);
      keptBitrateNotice = true;
    }
    // Re-check the bitrate warnings, e.g. for the Ethernet port of the TV
    warnBitrate();
    return;
  }
  console.log('%c[index.js, applyBitratePresets]', 'color: green;', 'Applying the bitrate preset of ' + preset + ' Mbps');
  $('#bitrateSlider')[0].MaterialSlider.change(String(preset));
  saveBitrate();
}

function warnBitrate() {
  var chosenBitrate = $('#bitrateSlider').val();
  // Which bitrate limit is exceeded, if any: the 100 Mbps Ethernet port that Samsung TVs usually have, or otherwise the
  // warning threshold of the TV (bitrateWarningKey() in tv_profile.js)
  const warningKey = bitrateWarningKey(chosenBitrate, getActiveConnectionType(), tvCapabilities);

  // Video bitrate warning for the 100 Mbps Ethernet port of the TV
  if (warningKey === VIDEO_WARNINGS.ETHERNET_BITRATE) {
    if (!ethernetBitrateWarning) {
      // Warn only if the TV is connected via Ethernet and the video bitrate exceeds what its port can carry
      showVideoWarning(warningKey);
      // Set flag for Ethernet bitrate warning
      ethernetBitrateWarning = true;
    }
    return;
  } else if (ethernetBitrateWarning) {
    // Reset the flag for Ethernet bitrate warning if the condition goes back to normal (80 Mbps or Wi-Fi)
    ethernetBitrateWarning = false;
  }

  // Video bitrate warning above the threshold of the TV (e.g. 150 Mbps on the tested model, 80 Mbps on other 4K TVs)
  if (!bitrateWarning && warningKey === VIDEO_WARNINGS.BITRATE_ABOVE_CAP) {
    showVideoWarning(warningKey);
    // Set flag for video bitrate warning
    bitrateWarning = true;
  } else if (bitrateWarning && warningKey !== VIDEO_WARNINGS.BITRATE_ABOVE_CAP) {
    // Reset the flag for video bitrate warning if the condition goes back to normal (at or below the threshold)
    bitrateWarning = false;
  }
}

function saveFramePacing() {
  setTimeout(() => {
    const chosenFramePacing = $('#framePacingSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveFramePacing]', 'color: green;', 'Saving frame pacing state: ' + chosenFramePacing);
    storeData('framePacing', chosenFramePacing, null);
  }, 100);
}

function saveLanguagePreference() {
  var chosenLanguage = $(this).data('value') || 'auto';
  $('#selectLanguage').text($(this).text()).attr('data-value', chosenLanguage).data('value', chosenLanguage);
  console.log('%c[index.js, saveLanguagePreference]', 'color: green;', 'Saving language preference value: ' + chosenLanguage);
  if (window.i18n && typeof window.i18n.applyLanguagePreference === 'function') {
    window.i18n.applyLanguagePreference(chosenLanguage).catch((error) => {
      console.warn('%c[index.js, saveLanguagePreference]', 'color: green;', 'Warning: failed to apply language: ' + error);
    });
  }
}

function saveIpAddressFieldMode() {
  setTimeout(() => {
    const chosenIpAddressFieldMode = $('#ipAddressFieldModeSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveIpAddressFieldMode]', 'color: green;', 'Saving IP address field mode state: ' + chosenIpAddressFieldMode);
    storeData('ipAddressFieldMode', chosenIpAddressFieldMode, null);
  }, 100);
}

// Show an order of the setting 'Sort the list of apps' in the settings (APP_SORT_ORDERS in menus.js)
function showAppSortOrder(order) {
  const chosenOrder = parseAppSortOrder(order);
  const item = $('.sortAppsListMenu li[data-value="' + chosenOrder + '"]');
  $('#selectSortAppsList').text(t(item.attr('data-i18n') || 'A to Z')).attr('data-value', chosenOrder).data('value', chosenOrder);
}

// Save the order chosen in the menu of the settings, and put the Smart Hub tiles in that order at once
function chooseAppSortOrder() {
  const chosenOrder = parseAppSortOrder($(this).attr('data-value'));
  showAppSortOrder(chosenOrder);
  console.log('%c[index.js, chooseAppSortOrder]', 'color: green;', 'Saving the order of the app list: ' + chosenOrder);
  storeData('sortAppsList', chosenOrder, null);

  if (Object.keys(_previewApps).length > 0) {
    reorderPreviewApps();
    savePreviewApps();
    updatePreviewData();
  }
}

function saveOptimizeGames() {
  setTimeout(() => {
    const chosenOptimizeGames = $('#optimizeGamesSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveOptimizeGames]', 'color: green;', 'Saving optimize games state: ' + chosenOptimizeGames);
    storeData('optimizeGames', chosenOptimizeGames, null);
  }, 100);
}

function saveRumbleFeedback() {
  setTimeout(() => {
    const chosenRumbleFeedback = $('#rumbleFeedbackSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveRumbleFeedback]', 'color: green;', 'Saving rumble feedback state: ' + chosenRumbleFeedback);
    storeData('rumbleFeedback', chosenRumbleFeedback, null);
  }, 100);
}

function saveMouseEmulation() {
  setTimeout(() => {
    const chosenMouseEmulation = $('#mouseEmulationSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveMouseEmulation]', 'color: green;', 'Saving mouse emulation state: ' + chosenMouseEmulation);
    storeData('mouseEmulation', chosenMouseEmulation, null);
  }, 100);
}

// Save the controller type that the stream announces to the PC for every gamepad: Auto (detected from the id of each
// gamepad, see controller_type.hpp), Xbox, PlayStation or Nintendo
function saveControllerType() {
  var chosenControllerType = $(this).data('value');
  $('#selectControllerType').text($(this).text()).attr('data-value', chosenControllerType).data('value', chosenControllerType);
  console.log('%c[index.js, saveControllerType]', 'color: green;', 'Saving controllerType value: ' + chosenControllerType);
  storeData('controllerType', chosenControllerType, null);
}

function saveAudioBackend() {
  var chosenAudioBackend = $(this).data('value');
  $('#selectAudioBackend').text($(this).text()).attr('data-value', chosenAudioBackend).data('value', chosenAudioBackend);
  console.log('%c[index.js, saveAudioBackend]', 'color: green;', 'Saving audioBackend value: ' + chosenAudioBackend);
  storeData('audioBackend', chosenAudioBackend, null);

  // Show only the settings that apply to the selected audio backend
  updateAudioBackendSettings();
}

// The audio backends do not share their tuning settings, so only show the
// settings that the selected backend actually uses while streaming
function updateAudioBackendSettings() {
  // Check if the audio output is disabled in the audio backend setting
  if (isAudioOutputDisabled()) {
    // Neither setting applies when the audio stream is discarded
    $('#audioConfigOption').hide();
    $('#audioSyncOption').hide();
    $('#audioJitterOption').hide();
    $('#audioClockSyncOption').hide();
    $('#decryptHostAudioOption').hide();
    $('#surroundQualityOption').hide();
    $('#webAudioStereoNote').hide();
  } else {
    // This setting applies to all active backends, so show it normally
    $('#decryptHostAudioOption').show();
    // The audio configuration only with the media player of the TV: the Web Audio backend always plays stereo
    // (getStreamAudioConfig()), which a line below the audio backend says in place of the two settings that don't apply
    $('#audioConfigOption').toggle(isAudioConfigurationAvailable());
    $('#webAudioStereoNote').toggle(!isAudioConfigurationAvailable());
    // The surround audio quality only with 5.1 and 7.1 there
    updateSurroundQualityOption();
    // Check which backend is selected and show the appropriate setting for that backend
    if (isWebAudioBackendSelected()) {
      // The Web Audio backend schedules the audio itself using the jitter buffer
      $('#audioSyncOption').hide();
      $('#audioJitterOption').show();
      $('#audioClockSyncOption').show();
    } else {
      // The EMSS backend drops audio packets to stay in sync instead of buffering them
      $('#audioJitterOption').hide();
      $('#audioClockSyncOption').hide();
      $('#audioSyncOption').show();
    }
  }
}

// Check whether the Web Audio backend is the currently selected audio backend
function isWebAudioBackendSelected() {
  return $('#selectAudioBackend').data('value') === 'WebAudio';
}

// Check whether the audio output is disabled in the audio backend setting
function isAudioOutputDisabled() {
  return $('#selectAudioBackend').data('value') === 'Disabled';
}

// Whether the audio configuration applies to the selected audio backend: only the media player of the TV plays 5.1 and
// 7.1, the Web Audio backend always plays stereo (getStreamAudioConfig()), and a disabled audio output plays nothing
function isAudioConfigurationAvailable() {
  return !isAudioOutputDisabled() && !isWebAudioBackendSelected();
}

function saveAudioConfiguration() {
  var chosenAudioConfig = $(this).data('value');
  $('#selectAudio').text($(this).text()).attr('data-value', chosenAudioConfig).data('value', chosenAudioConfig);
  console.log('%c[index.js, saveAudioConfiguration]', 'color: green;', 'Saving audioConfig value: ' + chosenAudioConfig);
  storeData('audioConfig', chosenAudioConfig, null);

  // Trigger warning check after changing audio configuration
  warnAudioConfiguration();
  // The surround audio quality shows with 5.1 and 7.1 only
  updateSurroundQualityOption();
}

// The surround audio quality of the settings: 'High', or 'Efficient' (the default, also for a value the settings don't
// know, DEFAULT_SURROUND_QUALITY in tv_profile.js)
function getSurroundQuality() {
  return loadedSurroundQuality($('#selectSurroundQuality').data('value'));
}

// Set the surround audio quality ('High' or 'Efficient') in the settings and store it: from its menu in the Audio
// Settings, and from the surround quality entry of the Stream Menu (menus.js)
function setSurroundQuality(quality) {
  const item = $('.surroundQualityMenu li').filter(function() {
    return $(this).data('value') === quality;
  });
  if (item.length === 0) {
    return;
  }
  $('#selectSurroundQuality').text(item.text().trim()).attr('data-value', quality).data('value', quality);
  console.log('%c[index.js, setSurroundQuality]', 'color: green;', 'Saving surroundQuality value: ' + quality);
  storeData('surroundQuality', quality, null);
}

function saveSurroundQuality() {
  setSurroundQuality($(this).data('value'));
}

// Whether the surround audio quality applies to the selected audio configuration: only 5.1 and 7.1 have it, and the
// stereo of the host keeps its high quality (audio_capabilities.hpp)
function isSurroundAudioSelected() {
  const audioConfig = $('#selectAudio').data('value');
  return audioConfig === '51Surround' || audioConfig === '71Surround';
}

// Show the surround audio quality only while the audio configuration is 5.1 or 7.1 and the media player of the TV
// plays it (isAudioConfigurationAvailable())
function updateSurroundQualityOption() {
  $('#surroundQualityOption').toggle(isAudioConfigurationAvailable() && isSurroundAudioSelected());
}

function warnAudioConfiguration() {
  var chosenAudioConfig = $('#selectAudio').data('value');

  // Audio configuration warning
  if (!audioWarning && (chosenAudioConfig === '71Surround' || chosenAudioConfig === '51Surround')) {
    // Warn only if audio configuration is selected to 5.1 or 7.1 Surround
    snackbarLogLong('Warning: Surround Sound (5.1/7.1) may not be supported by your TV and is not guaranteed to work due to platform limitations!');
    // Set flag for audio configuration warning
    audioWarning = true;
  } else if (audioWarning && (chosenAudioConfig === 'Stereo')) {
    // Reset the flag for audio configuration warning if the condition goes back to normal (Stereo)
    audioWarning = false;
  }
}

function saveAudioSync() {
  setTimeout(() => {
    const chosenAudioSync = $('#audioSyncSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveAudioSync]', 'color: green;', 'Saving audio sync state: ' + chosenAudioSync);
    storeData('audioSync', chosenAudioSync, null);
  }, 100);
}

function saveAudioClockSync() {
  setTimeout(() => {
    const chosenAudioClockSync = $('#audioClockSyncSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveAudioClockSync]', 'color: green;', 'Saving audio clock sync state: ' + chosenAudioClockSync);
    storeData('audioClockSync', chosenAudioClockSync, null);
  }, 100);
}

function saveAudioJitter() {
  var chosenAudioJitter = $('#jitterSlider').val();
  $('#selectAudioJitter').html(chosenAudioJitter + ' ms');
  console.log('%c[index.js, saveAudioJitter]', 'color: green;', 'Saving audio jitter buffer: ' + chosenAudioJitter);
  storeData('audioJitter', chosenAudioJitter, null);
}

function savePlayHostAudio() {
  setTimeout(() => {
    const chosenPlayHostAudio = $('#playHostAudioSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, savePlayHostAudio]', 'color: green;', 'Saving play host audio state: ' + chosenPlayHostAudio);
    storeData('playHostAudio', chosenPlayHostAudio, null);
  }, 100);
}

function saveVideoQos() {
  setTimeout(() => {
    const chosenVideoQos = $('#videoQosSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveVideoQos]', 'color: green;', 'Saving prioritize picture on Wi-Fi state: ' + chosenVideoQos);
    storeData('videoQos', chosenVideoQos, null);
  }, 100);
}

function saveAudioQos() {
  setTimeout(() => {
    const chosenAudioQos = $('#audioQosSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveAudioQos]', 'color: green;', 'Saving prioritize sound on Wi-Fi state: ' + chosenAudioQos);
    storeData('audioQos', chosenAudioQos, null);
  }, 100);
}

function saveDecryptHostAudio() {
  setTimeout(() => {
    const chosenDecryptHostAudio = $('#decryptHostAudioSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveDecryptHostAudio]', 'color: green;', 'Saving decrypt host audio state: ' + chosenDecryptHostAudio);
    storeData('decryptHostAudio', chosenDecryptHostAudio, null);

    // A note when enabling decrypt host audio: Sunshine supports the encryption of the audio that it asks for, so it
    // keeps working there, only without any need
    if (chosenDecryptHostAudio) {
      snackbarLogLong('Only Wolf and Punktfunk-style hosts need this. With Sunshine it only turns on the encryption of the audio, which isn\'t needed.');
    }
  }, 100);
}

function saveVideoCodec() {
  var chosenVideoCodec = $(this).data('value');
  const selectedH264Codec = $('#h264').data('value');
  const enabledHdrMode = $('#hdrModeSwitch').parent().hasClass('is-checked');

  // Check if HDR mode is enabled and prevent any incompatible HDR codec from being selected
  if (enabledHdrMode && chosenVideoCodec === selectedH264Codec) { // Selecting H.264 while HDR mode is enabled
    // H.264 does not support HDR profile, so stay on H.264 codec
    updateVideoCodec('#h264', selectedH264Codec);
    snackbarLog('H.264 has no HDR, so HDR is off.');
    // Turn off the HDR mode switch and save the state
    document.querySelector('#hdrModeBtn').MaterialSwitch.off();
    updateHdrMode();
  } else { // Selecting other video codecs while HDR mode is disabled
    // Continue to select the SDR profile of other video codecs
    updateVideoCodec(this, chosenVideoCodec);
  }
}

function updateVideoCodec(chosenCodecId, chosenCodecValue) {
  // Show the name of the codec without the note that the menu entry may have (labelVideoCodecSupport())
  $('#selectCodec').text(getMenuItemLabel(chosenCodecId)).attr('data-value', chosenCodecValue).data('value', chosenCodecValue);
  console.log('%c[index.js, updateVideoCodec]', 'color: green;', 'Saving video codec value: ' + chosenCodecValue);
  storeData('videoCodec', chosenCodecValue, null);

  // Trigger warning check after changing video codec
  warnVideoCodec();
  warnH264();
}

function warnVideoCodec() {
  var chosenVideoCodec = $('#selectCodec').data('value');

  // Video codec warning
  if (!codecWarning && (chosenVideoCodec === 'AV1')) {
    // Warn only if video codec is selected to AV1
    snackbarLogLong('Warning: AV1 needs a host GPU with an AV1 encoder and a TV with an AV1 decoder. If the host PC can\'t encode AV1, the stream uses HEVC instead.');
    // Set flag for video codec warning
    codecWarning = true;
  } else if (codecWarning && (chosenVideoCodec === 'HEVC' || chosenVideoCodec === 'H264')) {
    // Reset the flag for video codec warning if the condition goes back to normal (HEVC or H.264)
    codecWarning = false;
  }
}

function saveHdrMode() {
  setTimeout(() => {
    // H.264 has no HDR profile, so HDR stays off with it. HEVC and AV1 switch to their HDR profile (Main10). The codec
    // menu offers no other codec.
    if ($('#selectCodec').data('value') === $('#h264').data('value')) {
      snackbarLog('H.264 has no HDR, so HDR is off.');
      // Turn off the HDR mode switch and save the state
      document.querySelector('#hdrModeBtn').MaterialSwitch.off();
      updateHdrMode();
    } else {
      // Toggle the HDR mode switch and save the state
      updateHdrMode();
      // Warn when HDR was switched on for a TV that doesn't report HDR support
      warnHdrMode();
    }
  }, 100);
}

function updateHdrMode() {
  setTimeout(() => {
    const chosenHdrMode = $('#hdrModeSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, updateHdrMode]', 'color: green;', 'Saving HDR mode state: ' + chosenHdrMode);
    storeData('hdrMode', chosenHdrMode, null);
  }, 100);
}

function saveFullRange() {
  setTimeout(() => {
    const chosenFullRange = $('#fullRangeSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveFullRange]', 'color: green;', 'Saving full range state: ' + chosenFullRange);
    storeData('fullRange', chosenFullRange, null);
  }, 100);
}

// Store the state of the game mode switch together with the Tizen version of the TV, so that a later start can tell a
// switch turned on before an update of the TV to Tizen 9.0 or newer from one turned on there after the compatibility
// warning (isGameModeFromBeforeTizen9() in tv_profile.js). A version that couldn't be read is stored as null.
function storeGameMode(gameMode) {
  storeData('gameMode', gameMode, null);
  storeData(GAME_MODE_PLATFORM_VERSION_KEY, platformVer, null);
}

// Show the compatibility warning of the Ultra low latency mode on Tizen 9.0 and newer, where the mode can freeze the
// picture: when the switch is turned on, and once after an update of the TV that kept the switch on
// (warnGameModeAfterTizenUpdate())
function showGameModeCompatibilityWarning() {
  warningDialog(t('Compatibility Warning'),
    t('The Ultra low latency mode is not compatible with Tizen %1$s due to platform changes introduced by Samsung.', platformVer) +
    t('Enabling this option may result in video freezing on the first rendered frame, black screen, unstable performance, and other streaming issues.<br><br>') +
    t('For more information about this incompatibility and the ForceGM variant, see <b>ForceGM variant and game mode</b> in the guide of Moonlight Plus, which the Support button at the top of the screen links to.')
  );
}

// Check at the start whether the Ultra low latency mode, which the stored settings turned on, was stored before an
// update of the TV to Tizen 9.0 or newer, and if so warn once. The settings keep the switch through such an update
// (Samsung moves older TVs to newer Tizen versions by firmware), while the compatibility warning used to come only when
// the switch was turned on. A stored value that can't be read leaves the check to the next start.
function checkGameModeAfterTizenUpdate() {
  getData(GAME_MODE_PLATFORM_VERSION_KEY, function(storedValue, isReadFailed) {
    if (isReadFailed) {
      return;
    }
    const storedPlatformVer = storedValue[GAME_MODE_PLATFORM_VERSION_KEY];
    if (!isGameModeFromBeforeTizen9(true, storedPlatformVer, platformVer)) {
      return;
    }
    console.warn('%c[index.js, checkGameModeAfterTizenUpdate]', 'color: green;', 'Warning: The Ultra low latency mode is on from ' +
      (storedPlatformVer ? 'Tizen ' + storedPlatformVer : 'a version that stored no Tizen version') + ', and the TV now runs Tizen ' + platformVer +
      ', where it can freeze the picture, so its compatibility warning shows once.');
    isGameModeUpdateWarningPending = true;
    scheduleGameModeUpdateWarning();
  });
}

// Show that warning once the hosts show, whichever of the settings and the hosts comes last, with a short delay so that
// the focus of the hosts view (restoreUiAfterWasmLoad()) is set first and the dialog takes it
function scheduleGameModeUpdateWarning() {
  if (isGameModeUpdateWarningPending && isStartupUiShown) {
    setTimeout(warnGameModeAfterTizenUpdate, 500);
  }
}

// Show the compatibility warning for a switch left on from before the update, and store the current Tizen version with
// the switch, so that it shows only once. Another open dialog (e.g. the Wake PC dialog of a PC picked as soon as the
// hosts showed) or a stream leaves no room for it, and a switch that was turned off in the meantime needs no warning; in
// the first two cases nothing is stored, so a later start shows it.
function warnGameModeAfterTizenUpdate() {
  if (!isGameModeUpdateWarningPending) {
    return;
  }
  isGameModeUpdateWarningPending = false;
  if (!$('#gameModeSwitch').parent().hasClass('is-checked')) {
    return;
  }
  if (isInGame || isDialogOpen) {
    console.log('%c[index.js, warnGameModeAfterTizenUpdate]', 'color: green;', 'Not showing the compatibility warning of the Ultra low latency mode ' +
      (isInGame ? 'during a stream' : 'over another dialog') + ', so a later start shows it.');
    return;
  }
  showGameModeCompatibilityWarning();
  storeData(GAME_MODE_PLATFORM_VERSION_KEY, platformVer, null);
}

// Check at the start whether the stored settings still ask for the notice about the default of 'Surround audio quality'
// (migrateSettingsSchema() stored it for an existing install whose surround stream changes by the default), and if so
// show it once the hosts show. A stored value that can't be read leaves the check to the next start.
function checkSurroundQualityNotice() {
  getData(SURROUND_QUALITY_NOTICE_KEY, function(storedValue, isReadFailed) {
    if (isReadFailed || storedValue[SURROUND_QUALITY_NOTICE_KEY] !== true) {
      return;
    }
    isSurroundQualityNoticePending = true;
    scheduleSurroundQualityNotice();
  });
}

// Show that notice once the hosts show, whichever of the settings and the hosts comes last, a moment after the
// compatibility warning of the Ultra low latency mode (scheduleGameModeUpdateWarning()), which goes first when both
// wait: the notice then waits for a later start
function scheduleSurroundQualityNotice() {
  if (isSurroundQualityNoticePending && isStartupUiShown) {
    setTimeout(showSurroundQualityNotice, 700);
  }
}

// Tell the user once that surround sound now streams in the quality Efficient unless High is chosen, what that means
// and where to change it back, and remove the stored notice. Another open dialog or a stream leaves no room for it, so
// nothing is removed then and a later start shows it. Settings that no longer stream surround in the default quality
// (another quality, stereo or another audio backend was chosen in the meantime) need no notice any more.
function showSurroundQualityNotice() {
  if (!isSurroundQualityNoticePending) {
    return;
  }
  isSurroundQualityNoticePending = false;
  if (isInGame || isDialogOpen) {
    console.log('%c[index.js, showSurroundQualityNotice]', 'color: green;', 'Not showing the notice about the default of the surround audio quality ' +
      (isInGame ? 'during a stream' : 'over another dialog') + ', so a later start shows it.');
    return;
  }
  removeData(SURROUND_QUALITY_NOTICE_KEY, null);
  if (!isAudioConfigurationAvailable() || !isSurroundAudioSelected() || getSurroundQuality() !== DEFAULT_SURROUND_QUALITY) {
    return;
  }
  console.log('%c[index.js, showSurroundQualityNotice]', 'color: green;', 'Showing the notice about the default of the surround audio quality.');
  warningDialog(t('Surround audio quality'),
    t('Surround sound now streams in the quality <b>Efficient</b> unless you choose otherwise: 256 instead of 1536 kbps for 5.1 (450 instead of 2048 kbps for 7.1), which lowers the load on the TV. For 5.1, High takes about twice the decoding time (measured on a PC). For music, High or Stereo (512 kbps) can sound better.') + '<br><br>' +
    t('To get the earlier quality back, set <b>Surround audio quality</b> to <b>High</b> in the Audio Settings, or <b>Surround quality</b> in the Stream Menu during a stream.')
  );
}

function saveGameMode() {
  setTimeout(() => {
    const chosenGameMode = $('#gameModeSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveGameMode]', 'color: green;', 'Saving game mode state: ' + chosenGameMode);
    storeGameMode(chosenGameMode);

    // Check if the Tizen version is 9.0 or higher and the Game Mode is turned on
    if (parseFloat(platformVer) >= 9.0 && chosenGameMode) {
      // Show a warning dialog when turning on Game Mode on Tizen 9.0 or higher
      setTimeout(() => showGameModeCompatibilityWarning(), 250);
    } else if (parseFloat(platformVer) < 9.0 && !chosenGameMode) { // Check if the Tizen version is lower than 9.0 and the Game Mode is turned off
      // Show a warning message when turning off Game Mode on compatible Tizen versions
      snackbarLogLong('Warning: Turning off the Ultra low latency mode may increase latency and affect your game streaming performance!');
    }
  }, 100);
}

function saveUnlockAllFps() {
  setTimeout(() => {
    const chosenUnlockAllFps = $('#unlockAllFpsSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveUnlockAllFps]', 'color: green;', 'Saving unlock all FPS state: ' + chosenUnlockAllFps);
    storeData('unlockAllFps', chosenUnlockAllFps, null);

    // Warning when enabling higher FPS options
    if (chosenUnlockAllFps) {
      // Show a warning message when enabling higher FPS options
      snackbarLogLong('Warning: Higher frame rates may not be fully supported by your TV and do not guarantee a smoother experience. Performance issues may occur due to platform limitations!');
    }
  }, 100);
}

function handleUnlockAllFps() {
  var currentFps = $('#selectFramerate').data('value');
  const addFramerate = $('.videoFramerateMenu').find('li[data-value="60"]');

  // Check if the Unlock all FPS switch is checked. The higher frame rates are 90 and 120 FPS (UNLOCKED_FRAME_RATES in
  // tv_profile.js): 144 FPS is gone, as upstream 7d8ab56 removed it, since the WASM player of Samsung TVs never starts
  // it (upstream dd7dfdf), and a stored 144 FPS is replaced before the settings load (migrateSettingsSchema()).
  if ($('#unlockAllFpsSwitch').prop('checked')) {
    console.log('%c[index.js, handleUnlockAllFps]', 'color: green;', 'Adding higher framerate options: 90, 120 FPS');
    // Check if any of the higher FPS options are absent to avoid duplicates
    if (!$('.videoFramerateMenu').find('li[data-value="90"], li[data-value="120"]').length) {
      // Insert all higher FPS options in correct order (90, 120)
      addFramerate.after(`
        <li class="mdl-menu__item" data-value="90" data-i18n="90 FPS">90 FPS</li>
        <li class="mdl-menu__item" data-value="120" data-i18n="120 FPS">120 FPS</li>
      `);
      // Attach click listeners only to the newly added FPS options
      $('.videoFramerateMenu li[data-value="90"], li[data-value="120"]').on('click', saveFramerate);
    }
  } else {
    console.log('%c[index.js, handleUnlockAllFps]', 'color: green;', 'Removing higher framerate options: 90, 120 FPS');
    // If unchecked, remove the higher FPS options from the selection menu
    $('.videoFramerateMenu li[data-value="90"], li[data-value="120"]').remove();
    // After removal, if a higher FPS option remains selected, then reset it to the default option
    if (['90', '120'].includes(String(currentFps))) {
      $('#selectFramerate').text('60 FPS').attr('data-value', '60').data('value', '60');
      console.log('%c[index.js, handleUnlockAllFps]', 'color: green;', 'Resetting framerate value to 60 FPS');
      storeData('frameRate', '60', null);
      // Update the bitrate value based on the selected frame rate, unless it was picked by hand
      applyBitratePresets();
      // Reset the resolution and frame rate warning, so that it shows again after the next switch to a higher frame rate
      warnResolutionFramerate();
      warnH264();
    }
  }
}

function saveDisableWarnings() {
  setTimeout(() => {
    const chosenDisableWarnings = $('#disableWarningsSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveDisableWarnings]', 'color: green;', 'Saving disable warnings state: ' + chosenDisableWarnings);
    storeData('disableWarnings', chosenDisableWarnings, null);
  }, 100);
}

// Levels of the performance statistics overlay, the same as kPerformanceStats* in wasm/compact_stats.hpp: Off, one compact
// line (formatCompactStatsLine() in messages.js) or every figure. The setting stores the number.
const PERFORMANCE_STATS_OFF = 0;
const PERFORMANCE_STATS_COMPACT = 1;
const PERFORMANCE_STATS_FULL = 2;

// The level of a stored or chosen value: 0, 1 or 2. The switch of earlier versions stored true (now Full) or false (Off),
// and anything else is Off.
function parsePerformanceStatsLevel(value) {
  if (value === true) {
    return PERFORMANCE_STATS_FULL;
  }
  const level = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return level === PERFORMANCE_STATS_COMPACT || level === PERFORMANCE_STATS_FULL ? level : PERFORMANCE_STATS_OFF;
}

// The level that the settings show, which the next stream starts with and the stats key of a running stream changes
function getPerformanceStatsLevel() {
  return parsePerformanceStatsLevel($('#selectPerformanceStats').attr('data-value'));
}

// Show a level in the settings
function showPerformanceStatsLevel(level) {
  const chosenLevel = parsePerformanceStatsLevel(level);
  const item = $('.performanceStatsMenu li[data-value="' + chosenLevel + '"]');
  $('#selectPerformanceStats').text(t(item.attr('data-i18n') || 'Off')).attr('data-value', chosenLevel).data('value', chosenLevel);
}

// Show and save a level: chosen in the settings, or reached with the stats key during a stream ('StatLevelMsg: ' of the
// WebAssembly module, see messages.js)
function savePerformanceStatsLevel(level) {
  const chosenLevel = parsePerformanceStatsLevel(level);
  showPerformanceStatsLevel(chosenLevel);
  console.log('%c[index.js, savePerformanceStatsLevel]', 'color: green;', 'Saving performance stats level: ' + chosenLevel);
  storeData('performanceStats', chosenLevel, null);
}

// Save the level chosen in the menu of the settings
function choosePerformanceStatsLevel() {
  savePerformanceStatsLevel($(this).attr('data-value'));
}

// The corners where the performance statistics can show during a stream (setting 'Statistics position'), the first one
// being the default. The idea and the four corners come from the fork of fidoboy (moonlight-tizen-ac3, GPL-3.0, 5bc0c57).
const STATS_POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

// The corner of a stored or chosen value, top left for anything else
function parseStatsPosition(value) {
  return STATS_POSITIONS.indexOf(value) >= 0 ? value : STATS_POSITIONS[0];
}

// Show a corner in the settings and move the statistics there, at the compact and the full level. At the top right they
// take the place of the connection warnings, which move to the top left, and in a right corner the Stream Menu opens
// on the left.
function showStatsPosition(position) {
  const chosenPosition = parseStatsPosition(position);
  const item = $('.statsPositionMenu li[data-value="' + chosenPosition + '"]');
  $('#selectStatsPosition').text(t(item.attr('data-i18n') || 'Top left')).attr('data-value', chosenPosition).data('value', chosenPosition);
  const overlay = document.getElementById('performance-stats');
  if (overlay) {
    STATS_POSITIONS.forEach((corner) => overlay.classList.toggle('stats-' + corner, corner === chosenPosition));
  }
  $('#connection-warnings').toggleClass('is-left', chosenPosition === 'top-right');
  // The Stream Menu takes the left side while the statistics take a right corner, so that it never covers them
  $('#streamMenuOverlay').toggleClass('is-left', chosenPosition === 'top-right' || chosenPosition === 'bottom-right');
}

// Save the corner chosen in the menu of the settings
function chooseStatsPosition() {
  const chosenPosition = parseStatsPosition($(this).attr('data-value'));
  showStatsPosition(chosenPosition);
  console.log('%c[index.js, chooseStatsPosition]', 'color: green;', 'Saving the position of the performance statistics: ' + chosenPosition);
  storeData('statsPosition', chosenPosition, null);
}

function saveRefFrameInvalidation() {
  setTimeout(() => {
    const chosenRefFrameInvalidation = $('#refFrameInvalidationSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveRefFrameInvalidation]', 'color: green;', 'Saving reference frame invalidation state: ' + chosenRefFrameInvalidation);
    storeData('refFrameInvalidation', chosenRefFrameInvalidation, null);

    // Warning when enabling the experimental reference frame invalidation
    if (chosenRefFrameInvalidation) {
      // Show a warning message, because the hardware decoder of the TV may not handle it correctly
      snackbarLogLong('Warning: Reference frame invalidation is experimental. If artifacts remain after a frame drop, disable it again!');
    }
  }, 100);
}

function saveHdrMetadata() {
  setTimeout(() => {
    const chosenHdrMetadata = $('#hdrMetadataSwitch').parent().hasClass('is-checked');
    console.log('%c[index.js, saveHdrMetadata]', 'color: green;', 'Saving HDR static metadata state: ' + chosenHdrMetadata);
    storeData('hdrMetadata', chosenHdrMetadata, null);

    // Warning when enabling the experimental HDR static metadata
    if (chosenHdrMetadata) {
      // Show a warning message, because the hardware decoder of the TV may not accept the added metadata
      snackbarLogLong('Warning: HDR static metadata is experimental. If HDR streams fail to start or look wrong, disable it again!');
    }
  }, 100);
}

// Apply the optimal streaming settings for this TV and its network connection (deriveOptimalSettings() in tv_profile.js),
// which are also the defaults of the video settings: the highest resolution of the panel up to 4K at 60 FPS with HEVC,
// HDR when the TV supports it and a bitrate for the network connection, with all frame rates unlocked only for a tested
// model with a high refresh rate panel (VERIFIED_PROFILES), and 'Optimize game settings' on. The bitrate then follows
// later changes of the resolution and frame rate with the bitrate presets, until the user picks one by hand. 'Surround
// audio quality' gets its default as well, Efficient, which a stream uses only with 5.1 or 7.1.
function applyOptimalStreamingSettings(connectionType) {
  console.log('%c[index.js, applyOptimalStreamingSettings]', 'color: green;', 'Applying the optimal streaming settings for the network connection: ' + connectionType);
  const optimalSettings = deriveOptimalSettings(tvCapabilities, connectionType);

  const optimalResolution = optimalSettings.resolution;
  const optimalResolutionItem = $('.videoResolutionMenu li[data-value="' + optimalResolution + '"]');
  $('#selectResolution').text(optimalResolutionItem.text()).attr('data-value', optimalResolution).data('value', optimalResolution);
  storeData('resolution', optimalResolution, null);

  // Select the frame rate before the higher frame rates may be locked below, which would otherwise reset a selected
  // higher frame rate on its own and apply the bitrate presets on the way
  const optimalFramerate = optimalSettings.frameRate;
  $('#selectFramerate').text(optimalFramerate + ' FPS').attr('data-value', optimalFramerate).data('value', optimalFramerate);
  storeData('frameRate', optimalFramerate, null);

  // Unlock the higher frame rates only for a tested model whose panel shows them (e.g. a tested model with a 144 Hz panel)
  if (optimalSettings.unlockAllFps) {
    document.querySelector('#unlockAllFpsBtn').MaterialSwitch.on();
  } else {
    document.querySelector('#unlockAllFpsBtn').MaterialSwitch.off();
  }
  storeData('unlockAllFps', optimalSettings.unlockAllFps, null);
  handleUnlockAllFps();

  // HEVC is the most efficient codec that every host GPU with HDR support can encode
  $('#selectCodec').text($('#hevc').text()).attr('data-value', optimalSettings.videoCodec).data('value', optimalSettings.videoCodec);
  storeData('videoCodec', optimalSettings.videoCodec, null);

  // Enable HDR on HDR-capable TVs, which streams HDR10 when HDR is enabled on the host and 10-bit SDR otherwise
  if (optimalSettings.hdrMode) {
    document.querySelector('#hdrModeBtn').MaterialSwitch.on();
  } else {
    document.querySelector('#hdrModeBtn').MaterialSwitch.off();
  }
  storeData('hdrMode', optimalSettings.hdrMode, null);

  // Keep the limited color range, which is the standard for video and preserves the detail in dark and bright areas
  document.querySelector('#fullRangeBtn').MaterialSwitch.off();
  storeData('fullRange', optimalSettings.fullRange, null);

  document.querySelector('#framePacingBtn').MaterialSwitch.on();
  storeData('framePacing', optimalSettings.framePacing, null);

  // Let Sunshine render the game at the resolution of the stream, when its display device configuration is on
  if (optimalSettings.optimizeGames) {
    document.querySelector('#optimizeGamesBtn').MaterialSwitch.on();
  } else {
    document.querySelector('#optimizeGamesBtn').MaterialSwitch.off();
  }
  storeData('optimizeGames', optimalSettings.optimizeGames, null);

  // The quality of 5.1 and 7.1 that keeps the load of the sound on the TV low
  setSurroundQuality(optimalSettings.surroundQuality);

  // Set the game mode based on the Tizen platform version and the WASM player (see getGameModeDefault() in tv_profile.js)
  if (optimalSettings.gameMode === false) {
    // Turn off for Tizen 9.0 and newer to avoid compatibility issues, where the ForceGM variant enables the game mode
    // instead, and for Tizen 5.5 with a WASM player that offers the mode
    document.querySelector('#gameModeBtn').MaterialSwitch.off();
    storeGameMode(false);
  } else if (optimalSettings.gameMode === true) {
    // Turn on for compatible Tizen versions (e.g., 6.0, 6.5, 7.0, 8.0)
    document.querySelector('#gameModeBtn').MaterialSwitch.on();
    storeGameMode(true);
  } else {
    // Turn off and disable for Tizen 5.5 due to lack of support, or for a WASM player that says that it doesn't offer
    // the mode, like on a fresh install, and remove a stored value, since any stored value enables the switch again at
    // the next start on Tizen 5.5. The Tizen version stored with it goes as well.
    document.querySelector('#gameModeBtn').MaterialSwitch.off();
    document.querySelector('#gameModeBtn').MaterialSwitch.disable();
    removeData('gameMode', null);
    removeData(GAME_MODE_PLATFORM_VERSION_KEY, null);
  }

  $('#bitrateSlider')[0].MaterialSlider.change(String(optimalSettings.bitrate));
  saveBitrate();
  // Let the bitrate presets follow later changes of the resolution and frame rate again, which they do until the
  // bitrate is picked by hand
  autoAdjustBitrate = true;
  storeData('autoAdjustBitrate', autoAdjustBitrate, null);

  // Re-run the one-shot warning checks so their flags match the applied resolution, frame rate and codec
  warnResolutionFramerate();
  warnH264();
  warnVideoCodec();
}

// Describe what the app detected about the TV for the optimal settings dialog, e.g. '4K panel, HDR, Tizen 9.0, Wi-Fi',
// which also tells a screenshot of the dialog what the settings are based on (see detectTvCapabilities() in
// tv_profile.js), ending with 'tested model' when its settings were tested on this model (VERIFIED_PROFILES). A product
// API that failed counts as a Full HD panel without HDR, like everywhere else in the app.
function describeDetectedTv(connectionType) {
  const parts = [];
  if (is8kPanel) {
    parts.push(t('8K panel'));
  } else if (is4kPanel) {
    parts.push(t('4K panel'));
  } else {
    parts.push(t('Full HD panel'));
  }
  parts.push(isHdrCapable ? t('HDR') : t('no HDR'));
  parts.push(platformVer ? t('Tizen %1$s', escapeHTML(platformVer)) : t('unknown Tizen version'));
  if (connectionType === 'ethernet') {
    parts.push(t('Ethernet'));
  } else if (connectionType === 'wifi') {
    parts.push(t('Wi-Fi'));
  } else {
    parts.push(t('unknown connection'));
  }
  if (tvCapabilities && tvCapabilities.profile) {
    parts.push(t('tested model'));
  }
  return parts.join(', ');
}

// Show the optimal streaming settings for this TV along with what was detected and advice for the network connection,
// and apply them once the user confirms, because they replace the stored video settings. The tiles show the resolution,
// frame rate, bitrate and codec, and the text lists the other settings only. Both come from the same function that
// applies them (deriveOptimalSettings() in tv_profile.js), so the dialog always matches what is applied.
function optimalSettingsDialog() {
  const connectionType = getActiveConnectionType();
  const optimalSettings = deriveOptimalSettings(tvCapabilities, connectionType);

  // Start with what the settings are based on, and whether they were tested on this model (describeDetectedTv())
  let message = t('Detected: %1$s', describeDetectedTv(connectionType)) + '<br><br>';

  // The line names 'Optimize game settings' of the Advanced Settings as well, which the optimal settings always turn on,
  // and 'Surround audio quality' of the Audio Settings, which they always set to Efficient (deriveOptimalSettings() in
  // tv_profile.js), within the lines that the dialog had before
  message += t('The following streaming settings will be applied:') + '<br>' +
    '&#8226; ' + (optimalSettings.unlockAllFps
      ? t('Video frame pacing on, limited color range, unlock all frame rates on, optimize game settings on, surround audio quality Efficient')
      : t('Video frame pacing on, limited color range, unlock all frame rates off, optimize game settings on, surround audio quality Efficient')) + '<br>';
  // Name the state of the ultra low latency mode, which depends on the Tizen version (the note below covers Tizen 9.0
  // and newer) and on whether the WASM player offers it
  if (optimalSettings.gameMode === true) {
    message += '&#8226; ' + t('Ultra low latency mode on') + '<br>';
  } else if (isGameModeUnavailable(tvCapabilities)) {
    message += '&#8226; ' + t('Ultra low latency mode off, because the video player of this TV doesn\'t offer it') + '<br>';
  } else if (optimalSettings.gameMode === false && !(parseFloat(platformVer) >= 9.0)) {
    // Below Tizen 9.0, off means Tizen 5.5 with a WASM player that offers the mode, where the switch can be turned on,
    // so say that Apply turns it off
    message += '&#8226; ' + t('Ultra low latency mode off') + '<br>';
  }
  message += '<br>';

  // Point the owners of a 4K or 8K TV with a 120 Hz panel to the higher frame rates, which stay locked without a tested
  // profile, because the refresh rate of the panel can't be detected and many TVs show 60 Hz (plan decision D7)
  if (!optimalSettings.unlockAllFps && (is4kPanel || is8kPanel)) {
    message += t('If this TV has a 120 Hz panel, you can turn on \'Unlock all frame rates\' below the frame rate to stream at up to 120 FPS.') + '<br><br>';
  }

  // Explain the bitrate limits of the network connection and how to stream without frame drops
  if (connectionType === 'ethernet') {
    message += t('The TV is connected via Ethernet. Samsung TVs usually have a 100 Mbps Ethernet port, so to avoid packet loss from the traffic bursts of the much faster host PC, set its network adapter to 100 Mbps Full Duplex or enable flow control on your switch. Use 5 GHz Wi-Fi for higher bitrates.');
  } else if (connectionType === 'wifi') {
    message += t('The TV is connected via Wi-Fi. Use a 5 GHz network with a strong signal and connect the host PC by cable.') + ' ';
    // Say how far the bitrate can go for this resolution, up to where the bitrate warning starts (bitrateRaiseLimit()
    // in tv_profile.js), which lies above the applied bitrate on the tested model, and what it costs: the advice is no
    // longer to raise it as long as no frames drop, since every frame of a higher bitrate takes longer to arrive (about
    // 0.6 to 0.8 ms per 10 Mbps in the one measurement there is, a 4K stream at 60 FPS over 5 GHz Wi-Fi)
    const raiseLimit = bitrateRaiseLimit(optimalSettings.resolution, optimalSettings.frameRate, tvCapabilities);
    if (raiseLimit > optimalSettings.bitrate) {
      message += t('Raise the bitrate only if fast scenes look blocky, up to %1$s Mbps: each additional 10 Mbps adds about 0.6 to 0.8 ms of latency, measured on one fast Wi-Fi connection.', raiseLimit);
    } else {
      message += t('This is the highest bitrate recommended for the video decoder of this TV. More would also add latency: about 0.6 to 0.8 ms per 10 Mbps, measured on one fast Wi-Fi connection.');
    }
  } else {
    message += t('The network connection type of the TV could not be detected, so a moderate bitrate will be applied.');
  }

  // Point to the ForceGM variant, because the game mode setting stays disabled on Tizen 9.0 and newer, unless it's
  // already installed
  if (parseFloat(platformVer) >= 9.0) {
    if (checkForceGMVariant()) {
      message += '<br><br>' + t('ForceGM variant detected: the app asks the TV for its Game Mode, so the Ultra low latency mode setting stays off here and the decoder uses the Low Latency mode.');
    } else {
      message += '<br><br>' + t('The Ultra low latency mode stays off on Tizen %1$s, so install the ForceGM variant for the lowest latency.', platformVer);
    }
  }

  var warningDialogOverlay = document.querySelector('#warningDialogOverlay');
  var warningDialog = document.querySelector('#warningDialog');

  // Set the title, which names the model when the TV reports it, and the message
  document.getElementById('warningDialogTitle').innerHTML = modelName
    ? t('Optimal settings for this TV (%1$s)', escapeHTML(modelName))
    : t('Optimal settings for this TV');
  document.getElementById('warningDialogText').innerHTML = message;
  // Show its main values as tiles above the text, filled from the same settings (launcher.js)
  warningDialog.classList.add('is-optimal');
  if (typeof Launcher !== 'undefined') {
    Launcher.fillValueTiles(document.getElementById('warningDialogValues'), optimalSettings);
  }

  // Show the Apply button next to the Cancel button, which this dialog names so instead of Continue and Close
  setWarningButtonLabels(true);
  $('#continueWarning').show();
  // Remove single-button class since both buttons are now visible
  warningDialog.classList.remove('single-button');

  // Show the dialog and push the view with the focus on Cancel, like the dialogs that confirm an action that can't be
  // undone: Apply replaces the video settings, e.g. AV1 and a bitrate picked by hand, so two presses of OK on the button
  // mustn't apply it. LEFT and RIGHT reach Apply.
  warningDialogOverlay.style.display = 'flex';
  warningDialog.showModal();
  isDialogOpen = true;
  pushConfirmationView(Views.WarningDialog);

  // Cancel — close the dialog and keep the current settings
  $('#closeWarning').off('click');
  $('#closeWarning').on('click', function() {
    console.log('%c[index.js, optimalSettingsDialog]', 'color: green;', 'Closing the optimal settings dialog without applying the settings.');
    warningDialogOverlay.style.display = 'none';
    warningDialog.close();
    isDialogOpen = false;
    // Restore the default state for future standard warnings
    $('#continueWarning').hide();
    setWarningButtonLabels(false);
    Navigation.pop();
    Navigation.switch();
  });

  // Apply — apply the settings
  $('#continueWarning').off('click');
  $('#continueWarning').on('click', function() {
    console.log('%c[index.js, optimalSettingsDialog]', 'color: green;', 'User confirmed the optimal settings. Applying the settings for the network connection: ' + connectionType);
    warningDialogOverlay.style.display = 'none';
    warningDialog.close();
    isDialogOpen = false;
    // Restore the default state for future standard warnings
    $('#continueWarning').hide();
    setWarningButtonLabels(false);
    Navigation.pop();
    applyOptimalStreamingSettings(connectionType);
    Navigation.switch();
    snackbarLog('The optimal streaming settings for this TV have been applied.');
  });
}

// Reset all settings to their default state and save the value data
function restoreDefaultsSettingsValues() {
  // Restore the video settings to the optimal streaming settings for this TV and its network connection, like a fresh
  // install, whose bitrate follows the resolution and frame rate until the user picks one by hand
  applyOptimalStreamingSettings(getActiveConnectionType());

  const defaultIpAddressFieldMode = true;
  document.querySelector('#ipAddressFieldModeBtn').MaterialSwitch.on();
  storeData('ipAddressFieldMode', defaultIpAddressFieldMode, null);
  // Show the IP address fields of the restored mode
  handleIpAddressFieldMode();

  const defaultSortAppsList = APP_SORT_ORDERS[0];
  showAppSortOrder(defaultSortAppsList);
  storeData('sortAppsList', defaultSortAppsList, null);

  // 'Optimize game settings' is part of the optimal streaming settings, which applyOptimalStreamingSettings() restored above

  const defaultRumbleFeedback = true;
  document.querySelector('#rumbleFeedbackBtn').MaterialSwitch.on();
  storeData('rumbleFeedback', defaultRumbleFeedback, null);

  const defaultMouseEmulation = false;
  document.querySelector('#mouseEmulationBtn').MaterialSwitch.off();
  storeData('mouseEmulation', defaultMouseEmulation, null);

  // The button mapping and the stick calibration of the controllers stay, like the hosts and the language: they belong
  // to the controllers, and the mapping has its own reset (ButtonMappingMenu in button_mapping.js)

  const defaultControllerType = 'Auto';
  $('#selectControllerType').text(t('Auto')).attr('data-value', defaultControllerType).data('value', defaultControllerType);
  storeData('controllerType', defaultControllerType, null);

  const defaultAudioBackend = 'EMSS';
  $('#selectAudioBackend').text(t('TV media player (EMSS)')).attr('data-value', defaultAudioBackend).data('value', defaultAudioBackend);
  storeData('audioBackend', defaultAudioBackend, null);
  // Show the settings of the restored audio backend
  updateAudioBackendSettings();

  const defaultAudioConfig = 'Stereo';
  $('#selectAudio').text(t('Stereo')).attr('data-value', defaultAudioConfig).data('value', defaultAudioConfig);
  storeData('audioConfig', defaultAudioConfig, null);

  // 'Surround audio quality' is part of the optimal streaming settings, which applyOptimalStreamingSettings() restored
  // above (Efficient); the restored stereo hides it
  updateSurroundQualityOption();

  const defaultAudioSync = false;
  document.querySelector('#audioSyncBtn').MaterialSwitch.off();
  storeData('audioSync', defaultAudioSync, null);

  const defaultAudioJitter = '100';
  $('#selectAudioJitter').html(defaultAudioJitter + ' ms');
  $('#jitterSlider')[0].MaterialSlider.change(defaultAudioJitter);
  storeData('audioJitter', defaultAudioJitter, null);

  const defaultAudioClockSync = false;
  document.querySelector('#audioClockSyncBtn').MaterialSwitch.off();
  storeData('audioClockSync', defaultAudioClockSync, null);

  const defaultPlayHostAudio = false;
  document.querySelector('#playHostAudioBtn').MaterialSwitch.off();
  storeData('playHostAudio', defaultPlayHostAudio, null);

  const defaultAudioQos = true;
  document.querySelector('#audioQosBtn').MaterialSwitch.on();
  storeData('audioQos', defaultAudioQos, null);

  const defaultVideoQos = true;
  document.querySelector('#videoQosBtn').MaterialSwitch.on();
  storeData('videoQos', defaultVideoQos, null);

  const defaultDecryptHostAudio = false;
  document.querySelector('#decryptHostAudioBtn').MaterialSwitch.off();
  storeData('decryptHostAudio', defaultDecryptHostAudio, null);

  const defaultRefFrameInvalidation = false;
  document.querySelector('#refFrameInvalidationBtn').MaterialSwitch.off();
  storeData('refFrameInvalidation', defaultRefFrameInvalidation, null);

  const defaultHdrMetadata = false;
  document.querySelector('#hdrMetadataBtn').MaterialSwitch.off();
  storeData('hdrMetadata', defaultHdrMetadata, null);

  const defaultDisableWarnings = false;
  document.querySelector('#disableWarningsBtn').MaterialSwitch.off();
  storeData('disableWarnings', defaultDisableWarnings, null);

  const defaultPerformanceStats = PERFORMANCE_STATS_OFF;
  showPerformanceStatsLevel(defaultPerformanceStats);
  storeData('performanceStats', defaultPerformanceStats, null);

  const defaultStatsPosition = STATS_POSITIONS[0];
  showStatsPosition(defaultStatsPosition);
  storeData('statsPosition', defaultStatsPosition, null);
}

// The keys of the remote that Moonlight registered, for the input test (input_test.js)
var registeredTvKeys = [];

function initSamsungKeys() {
  console.log('%c[index.js, initSamsungKeys]', 'color: green;', 'Initializing TV keys...');

  // For explanation on ordering, see: https://developer.samsung.com/smarttv/develop/guides/user-interaction/keyboardime.html
  var handler = {
    initRemoteController: true,
    buttonsToRegister: [
      'ColorF0Red',      // F1
      'ColorF1Green',    // F2
      'ColorF2Yellow',   // F3
      'ColorF3Blue',     // F4
      //'SmartHub',      // F5
      'Source',          // F6
      'ChannelList',     // F7
      //'VolumeMute',    // F8
      //'VolumeDown',    // F9
      //'VolumeUp',      // F10
      'ChannelDown',     // F11
      'ChannelUp',       // F12
    ],
    onKeydownListener: remoteControllerHandler
  };

  console.log('%c[index.js, initSamsungKeys]', 'color: green;', 'Initializing TV platform...');
  platformOnLoad(handler);

  // Register the media keys one by one: Play/Pause (or Play and Pause) opens the Stream Menu during a stream and the menu
  // of a host or app otherwise (remote_controller.js). A TV that refuses one of them, e.g. for a remote without it, must
  // not stop the others, so RED, YELLOW and the gamepad combo stay the fallback.
  registeredTvKeys = handler.buttonsToRegister.slice();
  ['MediaPlayPause', 'MediaPlay', 'MediaPause'].forEach(function(keyName) {
    try {
      tizen.tvinputdevice.registerKey(keyName);
      registeredTvKeys.push(keyName);
    } catch (error) {
      console.warn('%c[index.js, initSamsungKeys]', 'color: green;', 'Warning: Failed to register the key ' + keyName + ': ' + error);
    }
  });
}

function initSpecialKeys() {
  console.log('%c[index.js, initSpecialKeys]', 'color: green;', 'Initializing special TV input keys...');

  // Find the video element that displays the streaming session
  var videoElement = document.getElementById('wasm_module');

  // During a stream, keep the keys that open the Stream Menu, and every key while it is open or while 'Shut down or
  // restart the PC' types its command (the keys would go into the Run dialog of the PC) and after it sent it, until the
  // TV ends the stream a moment later (a key could close the window of the command prompt that waits on the PC), away
  // from the PC: this listener runs before the keyboard handler of the stream on the video element, which sends the
  // keys to the PC while the pointer is locked. The key handler of the remote gets them instead (menus.js,
  // remote_controller.js). The last key that went to the menu stays away from the PC until it is released, also once it
  // closed the menu, e.g. RETURN or OK on Resume: the auto-repeat of a held key would press it on the PC (OK as Enter,
  // RETURN as Esc through the handler below), and the PC wouldn't get its release, which would leave Enter held there.
  var streamMenuKeyCode = null;
  ['keydown', 'keyup'].forEach(function(eventType) {
    window.addEventListener(eventType, function(e) {
      if (isInGame !== true) {
        streamMenuKeyCode = null;
        return;
      }
      var isMenuKey = isStreamMenuOpen ||
        (typeof isPcPowerSequenceRunning === 'function' && (isPcPowerSequenceRunning() || isPcPowerCommandSent())) ||
        isMenuKeyEvent(e);
      var isHeldMenuKey = streamMenuKeyCode !== null && e.keyCode === streamMenuKeyCode;
      if (!(isMenuKey || isHeldMenuKey)) {
        return;
      }
      // While the field of 'Type text…' in the Stream Menu takes the text, its keys go to the field and nowhere else:
      // stopping them here keeps them from the key handler of the menus and from the stream, and typing in the field
      // is their default action, which stays. Only the keys that send, cancel or leave the field and the keys of the
      // remote with an action in the menu are handled (handleStreamTextKey() in menus.js).
      if (isStreamMenuOpen && isStreamTextFieldEvent(e)) {
        e.stopPropagation();
        if (e.type === 'keyup') {
          if (isHeldMenuKey) {
            streamMenuKeyCode = null;
          }
        } else if (handleStreamTextKey(e)) {
          e.preventDefault();
          streamMenuKeyCode = e.keyCode;
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'keyup') {
        if (isHeldMenuKey) {
          streamMenuKeyCode = null;
        }
      } else if (isMenuKey) {
        streamMenuKeyCode = e.keyCode;
        remoteControllerHandler(e);
      }
    }, true);
  });
  // A key whose release went elsewhere, e.g. while another app had the focus, isn't held any more
  window.addEventListener('blur', function() {
    streamMenuKeyCode = null;
  });

  // Lock the pointer for the stream, which sends keys and mouse buttons to the PC only while it is locked: a mouse button
  // press on the unlocked pointer only locks it (HandleMouseDown() in wasm/input.cpp). Only while the pointer isn't locked
  // yet, because the stream sends a mouse button press without a release for a click on the locked pointer, which would
  // leave the left mouse button of the host held down.
  function lockStreamPointer() {
    if (!document.pointerLockElement) {
      videoElement.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true, cancelable: true, view: window, clientX: 0, clientY: 0
      }));
    }
  }

  // Listen for keydown events on the video element
  videoElement.addEventListener('keydown', function(e) {
    if (isInGame !== true) {
      return;
    }
    if (e.key === 'XF86Back') {
      // RETURN sends the Escape key (ESC) to the host while streaming, and gives the stream the keys
      sendEscapeKeyToHost();
      lockStreamPointer();
    } else if (isStreamConnected && isPcKeyEvent(e)) {
      // The first key of the PC while the pointer isn't locked (at the start of a stream, after the background, after the
      // Stream Menu or a power command that found it unlocked) gives the stream the keys. It doesn't reach the PC itself:
      // the module sends nothing before the lock, which comes after this event (pointerlockchange), and its release,
      // which can come after the lock, isn't sent alone (HandleKeyUp() in wasm/input.cpp). Esc and the modifier keys
      // leave that to the next key, since the browser refuses them the lock (canKeyLockPointer()).
      if (canKeyLockPointer(e)) {
        lockStreamPointer();
      }
      // No default action of a key of the PC runs in a stream: the module prevents it while the pointer is locked and
      // leaves it to the browser before, where Tab moved the focus off the video, after which no key reached the stream
      // until the Stream Menu gave it back
      e.preventDefault();
    }
  });
}

// Translate an answer of the checks of tv_profile.js ('yes', 'no' or 'unknown') for System information
function describeCheckAnswer(answer) {
  if (answer === 'yes') {
    return t('Yes');
  }
  return answer === 'no' ? t('No') : t('Unknown');
}

// Describe the answers of the decoder check (probeVideoDecoders() in tv_profile.js) as the lines of System information:
// the codecs at the level that streams up to 1080p at 60 FPS with H.264 and up to 4K at 60 FPS with the other codecs use,
// e.g. 'H.264: Yes, HEVC: Yes, HEVC Main10: Yes, AV1: No, AV1 Main10: No', H.264 at level 5.1, which H.264 streams above
// 1080p at 60 FPS use, and the codecs at level 5.2, which faster 4K streams use. Answers that don't count give one line.
function describeVideoDecoderProbe() {
  if (!videoDecoderProbe.reliable) {
    return [t('Video decoders (MediaSource check): %1$s', videoDecoderProbe.reason === 'unavailable'
      ? t('Unknown (not available)')
      : t('Unknown (the answers of the TV are not reliable)'))];
  }
  // Each codec and its answer through t(), so that French puts a no-break space before the colon
  const describe = (probes) => probes.map((probe) => t('%1$s: %2$s', probe.codec,
    describeCheckAnswer(videoDecoderProbe.results[probe.mimeType]))).join(', ');
  const isH264Level51 = (probe) => probe.codec === 'H.264' && probe.level === '5.1';
  return [
    t('Video decoders (MediaSource check): %1$s', describe(VIDEO_DECODER_PROBES.filter((probe) => probe.level !== '5.2' && !isH264Level51(probe)))),
    t('Video decoders at level 5.1 (H.264 above 1080p): %1$s', describe(VIDEO_DECODER_PROBES.filter(isH264Level51))),
    t('Video decoders at level 5.2 (4K above 60 FPS): %1$s', describe(VIDEO_DECODER_PROBES.filter((probe) => probe.level === '5.2'))),
  ];
}

// Describe the controller type that the stream announces to the PC for a gamepad (describeGamepad() in gamepad.js), as
// System information shows it: the type that Auto detects from the id of the gamepad, unless the 'Controller type sent
// to the PC' setting overrides it, which then names the detected type as well, like the stream log does (gamepad.cpp),
// e.g. 'PlayStation (setting, detected: Xbox)'
function describeGamepadType(info, controllerTypeSetting) {
  const detectedType = info.type === 'Unknown' ? t('Unknown') : info.type;
  if (controllerTypeSetting && controllerTypeSetting !== 'Auto' && controllerTypeSetting !== info.type) {
    return t('%1$s (setting, detected: %2$s)', controllerTypeSetting, detectedType);
  }
  return detectedType;
}

// The report of the last stream and the settings it is judged with (diagnostics.js), shown in System information
var lastSessionReport = null;
var lastSessionReportOptions = {};

// Keep the report of a stream that ended (the message of VidDecCleanup() in wasm/wasmplayer.cpp, handleMessage() in
// messages.js), and log it with its hints
function keepSessionReport(json) {
  const report = parseSessionReport(json);
  if (!report) {
    // Say why, and show the whole text with its control characters escaped, in parts that fit a line of the diagnostic
    // log (400 characters), so that a photo of the log shows what the module sent
    let reason = 'not an object';
    try {
      JSON.parse(json);
    } catch (error) {
      reason = error.message;
    }
    console.warn('%c[index.js, keepSessionReport]', 'color: green;', 'Warning: The report of the session can\'t be read (' +
      reason + ', ' + json.length + ' characters)');
    const text = JSON.stringify(json);
    for (let start = 0; start < text.length; start += 300) {
      console.warn('%c[index.js, keepSessionReport]', 'color: green;', 'Report text at ' + start + ': ' +
        text.slice(start, start + 300));
    }
    return;
  }
  lastSessionReport = report;
  // The settings that the hints depend on: a hint names a remedy only where the session didn't already use it
  lastSessionReportOptions = { refFrameInvalidation: $('#refFrameInvalidationSwitch').parent().hasClass('is-checked'),
    surroundQuality: streamSurroundQuality, audioSync: $('#audioSyncSwitch').parent().hasClass('is-checked') };
  console.log('%c[index.js, keepSessionReport]', 'color: green;', 'Hints of the session report: ' +
    getSessionReportHints(report, lastSessionReportOptions).join(', '));
  // Once per stream, what the video element of the stream counted (getVideoPlaybackQuality() from Chromium 80 on, and
  // the older webkit counters), next to the frames of the stream in its report. Only logged, to learn whether the TV
  // fills these counters for its media player at all. The module posts the report before it closes the media source
  // (VidDecCleanup() in wasmplayer.cpp, then CloseMediaSource() in main.cpp), but the message reaches this page on its
  // own time, so the source may be closed by now; each stream sets the source anew.
  try {
    const video = document.getElementById('wasm_module');
    const counters = [];
    if (video && typeof video.getVideoPlaybackQuality === 'function') {
      const quality = video.getVideoPlaybackQuality();
      counters.push('total ' + quality.totalVideoFrames + ', dropped ' + quality.droppedVideoFrames);
    }
    if (video && typeof video.webkitDecodedFrameCount === 'number') {
      counters.push('webkit decoded ' + video.webkitDecodedFrameCount + ', dropped ' + video.webkitDroppedFrameCount);
    }
    console.log('%c[index.js, keepSessionReport]', 'color: green;', 'Frames of the video element: ' +
      (counters.length > 0 ? counters.join('; ') : (video ? 'no counters' : 'no element')) + '; frames of the stream: ' +
      report.frames);
  } catch (error) {
    console.warn('%c[index.js, keepSessionReport]', 'color: green;',
      'Warning: Failed to read the frames of the video element: ' + error);
  }
  // The lines that the module logged at the end of the stream belong to its session
  DiagnosticLog.takeNative();
}

// Tell once that the app ended during the last stream the last time it ran (StreamHeartbeat in diagnostics.js)
function reportUnfinishedStream() {
  const previousRun = StreamHeartbeat.takePreviousRun();
  if (!previousRun) {
    return;
  }
  console.warn('%c[index.js, reportUnfinishedStream]', 'color: green;', 'Warning: The app ended during a stream the last time it ran: the stream had run for about ' +
    previousRun.minutes + ' minutes, its last heartbeat was at ' + new Date(previousRun.lastBeat).toISOString() + '.');
  snackbarLogLong('Moonlight ended during the last stream, e.g. after a crash or when the TV was switched off. Its diagnostic log was in memory only.');
}

function loadSystemInfo() {
  console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'Loading system information...');
  const systemInfoPlaceholder = document.getElementById('systemInfoBtn');
  const isForceGMVariant = checkForceGMVariant(); // Check if the currently installed app is the ForceGM variant
  const buildVer = getBuildVersion(appInfo.version);
  // What the app detected about the TV (detectTvCapabilities() in tv_profile.js), which the optimal streaming settings
  // are based on, and the current network connection type
  const connectionType = getActiveConnectionType();
  const panelText = is8kPanel ? '8K' : (is4kPanel ? '4K' : 'Full HD');
  const connectionText = connectionType === 'ethernet' ? 'Ethernet' : (connectionType === 'wifi' ? 'Wi-Fi' : '');
  const testedProfile = tvCapabilities.profile ? tvCapabilities.profile.id : '';
  const modelYearHint = tvCapabilities.modelYearHint;
  // Whether the WASM player offers the Ultra Low Latency mode of the game mode, and what the browser answered about
  // the video codecs of the WASM player (detectWasmPlayerFeatures() and probeVideoDecoders() in tv_profile.js), so a
  // screenshot shows what the TV reports next to what it accepted
  const ultraLowLatencyText = describeCheckAnswer(wasmPlayerFeatures.ultraLowLatency);
  const apiLevelsText = wasmPlayerFeatures.apiLevels && wasmPlayerFeatures.apiLevels.length > 0 ? wasmPlayerFeatures.apiLevels.join(', ') : '';
  // The version and the features of the WASM player as its glue code sees them (detectWasmPlayerReport()), e.g. to tie
  // a freeze to a player version; what isApiFeatureSupported() answered for each feature is in the log line at the start.
  // An empty list has a text of its own, which says "none" in the gender of the word for the features.
  const playerVersionText = wasmPlayerReport.version ? wasmPlayerReport.version : t('Unknown');
  const hasPlayerFeatures = wasmPlayerReport.features === null || wasmPlayerReport.features.length > 0;
  const videoDecoderLines = describeVideoDecoderProbe();
  // The connected gamepads (Controller in gamepad.js), so a user can see whether the TV found a controller, whether it
  // has the standard layout that the menus and the stream expect, and which controller type the stream announces
  // (describeGamepadType())
  const connectedGamepads = Controller.getConnectedGamepads();

  // Get the system information from the TV
  if (systemInfoPlaceholder) {
    const controllerTypeSetting = String($('#selectControllerType').data('value') || 'Auto');
    const gamepadsText = connectedGamepads.length === 0 ? t('Controllers: None') : connectedGamepads.map((info) =>
      t('Controller %1$s: %2$s (%3$s, %4$s buttons, %5$s axes, rumble: %6$s, type: %7$s)', info.index, info.name ? info.name : t('Unknown'),
        info.mapping === 'standard' ? t('standard layout') : t('non-standard layout'), info.buttons, info.axes,
        info.rumble ? t('Yes') : t('No'), describeGamepadType(info, controllerTypeSetting))
    ).join('\n');
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'App Version: ' + appInfo.name + (isForceGMVariant ? '-ForceGM' : '') + ' v' + buildVer);
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'Platform Version: Tizen ' + (platformVer ? platformVer : 'Unknown'));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'TV Model Series: ' + (modelSeries ? modelSeries : 'Unknown'));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'TV Model Name: ' + (modelName ? modelName : 'Unknown'));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'TV Model Group: ' + (modelGroup ? modelGroup : 'Unknown') + (modelYearHint ? ' (model year ' + modelYearHint + ')' : ''));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'Panel: ' + panelText);
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'HDR Support: ' + (isHdrCapable ? 'Yes' : 'No'));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'Network Connection Type: ' + (connectionText ? connectionText : 'Unknown'));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'Tested Profile: ' + (testedProfile ? testedProfile : 'None'));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'WASM Player: ' + JSON.stringify(wasmPlayerFeatures));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'Video Decoders (MediaSource check): ' + videoDecoderProbe.reason + ', answers ' + JSON.stringify(videoDecoderProbe.answers));
    console.log('%c[index.js, loadSystemInfo]', 'color: green;', 'Gamepads: ' + (connectedGamepads.length === 0 ? 'None' : connectedGamepads.map((info) => info.index + ' (' + Controller.formatGamepadInfo(info) + ')').join(', ')) +
      ' (controller type setting: ' + controllerTypeSetting + ')');
    // Insert the system information into the placeholder. The model year after the model group is only a hint from the
    // model group, since Samsung sells the models of one year for longer, so it never decides a setting.
    systemInfoPlaceholder.innerText =
      t('App Version: %1$s v%2$s', appInfo.name + (isForceGMVariant ? '-ForceGM' : ''), buildVer) + '\n' +
      t('Platform Version: Tizen %1$s', platformVer ? platformVer : t('Unknown')) + '\n' +
      t('TV Firmware Version: %1$s', tvFirmware.version ? tvFirmware.version : t('Unknown')) + '\n' +
      t('TV Model Series: %1$s', modelSeries ? modelSeries : t('Unknown')) + '\n' +
      t('TV Model Name: %1$s', modelName ? modelName : t('Unknown')) + '\n' +
      (modelGroup && modelYearHint ? t('TV Model Group: %1$s (model year %2$s)', modelGroup, modelYearHint) :
        t('TV Model Group: %1$s', modelGroup ? modelGroup : t('Unknown'))) + '\n' +
      t('Panel: %1$s', panelText) + '\n' +
      t('HDR Support: %1$s', isHdrCapable ? t('Yes') : t('No')) + '\n' +
      t('Network Connection Type: %1$s', connectionText ? t(connectionText) : t('Unknown')) + '\n' +
      (testedProfile ? t('Tested Profile: %1$s', testedProfile) : t('Tested Profile: None')) + '\n' +
      t('Ultra Low Latency mode (Game mode): %1$s', ultraLowLatencyText) + '\n' +
      t('WASM player API levels: %1$s', apiLevelsText ? apiLevelsText : t('Unknown')) + '\n' +
      (hasPlayerFeatures ? t('WASM player version: %1$s, features: %2$s', playerVersionText,
        wasmPlayerReport.features === null ? t('Unknown') : wasmPlayerReport.features.join(', ')) :
        t('WASM player version: %1$s, features: none', playerVersionText)) + '\n' +
      videoDecoderLines.map((line) => line + '\n').join('') +
      gamepadsText + '\n\n' +
      describeSessionReport(lastSessionReport, lastSessionReportOptions).join('\n');
  } else {
    // Without its element there is nowhere to show the system information, so only log it
    console.error('%c[index.js, loadSystemInfo]', 'color: green;', 'Error: Failed to load system information, since its element is missing!');
  }
}

function loadUserData() {
  console.log('%c[index.js, loadUserData]', 'color: green;', 'Loading stored user data...');
  openIndexDB(loadUserDataCb);
}

function loadUserDataCb() {
  // Take the one-time settings snapshot of an existing install before any stored setting is loaded
  migrateSettingsSchema(loadStoredSettings);
}

// Bring the stored settings to the current settings schema (SETTINGS_SCHEMA_VERSION in tv_profile.js), then call the
// callback function. Up to settings schema 1, the default of a video setting was worked out again at every start and
// never stored, so a new default in a later build would also change every existing install where the user never
// touched that setting. So an existing install, which created its unique ID at an earlier start, stores the defaults of
// settings schema 1 once for every video setting that is still unset (legacySettingsSnapshot() in tv_profile.js), and
// shows exactly what it showed before. A fresh install only stores the schema version and gets the defaults derived
// for its TV. The unique ID of a fresh install is stored together with the schema version (loadHTTPCertsCb()), and both
// are read here in one transaction, so a fresh install is never mistaken for an existing one, whichever runs first.
// An existing install of settings schema 2 or older also stores the defaults of settings schema 2 that settings schema 3
// changed (schema2Snapshot()) and what replaces the settings that settings schema 3 removed (schema3Replacements()),
// and drops the stored values of those settings, which are logged first, so that the diagnostic log still says what was
// set. An existing install of settings schema 3 or older stores the defaults of settings schema 3 that settings schema 4
// changed (schema3Snapshot()), and only those: the steps of settings schema 3 already ran for an install of it. An
// existing install of settings schema 4 or older stores nothing for settings schema 5, whose new default of 'Surround
// audio quality' it gets unless it chose a quality, only the notice about it where its stream changes by it. At every
// start, whatever the settings schema, a stored frame rate that the frame rate menu no longer offers (the 144 FPS of
// 2.2.0 and earlier) is replaced as well (frameRateReplacements() in tv_profile.js), here where every value it depends on
// has been read and before the loaders, which then load the replacement like any stored value.
function migrateSettingsSchema(callbackFunction) {
  const keys = ['uniqueid', SETTINGS_SCHEMA_KEY].concat(LEGACY_SNAPSHOT_KEYS, Object.keys(SCHEMA_2_DEFAULTS), SCHEMA_3_REMOVED_KEYS,
    Object.keys(SCHEMA_3_DEFAULTS), ['surroundQuality', 'audioConfig', 'audioBackend'])
    .filter(function(key, index, allKeys) {
      // Read each key once (e.g. optimizeBitrate is a key of both the snapshot and the removed settings)
      return allKeys.indexOf(key) === index;
    });
  getMultipleData(keys, function(storedValues) {
    if (storedValues === null) {
      // Leave everything as it is when the settings can't be read, and try again at the next start
      console.warn('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Warning: Failed to read the stored settings, so the settings schema stays as it is.');
      callbackFunction();
      return;
    }
    const storedSchema = storedValues[SETTINGS_SCHEMA_KEY];
    const isCurrentSchema = storedSchema != null && storedSchema >= SETTINGS_SCHEMA_VERSION;
    let migratedValues = {};
    if (isCurrentSchema) {
      console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Settings schema: ' + storedSchema);
    } else if (storedSchema == null && storedValues.uniqueid == null) {
      console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Fresh install, using the optimal streaming settings for this TV as the defaults.');
    } else {
      // The settings schema of the install, where an existing install without one is of settings schema 1
      const installSchema = storedSchema == null ? 1 : storedSchema;
      if (storedSchema == null) {
        migratedValues = legacySettingsSnapshot(storedValues, tvCapabilities, getActiveConnectionType());
        console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Existing install without a settings schema, storing the previous defaults of the unset video settings: ' + JSON.stringify(migratedValues));
      }
      if (installSchema < 3) {
        const schema2Values = schema2Snapshot(storedValues);
        console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Existing install of settings schema ' + installSchema + ', storing the defaults of settings schema 2 that changed: ' + JSON.stringify(schema2Values));
        Object.assign(migratedValues, schema2Values);
        // What replaces the removed settings, e.g. 'Optimize bitrate presets' that was on keeps the bitrate following the
        // video settings (schema3Replacements())
        const replacements = schema3Replacements(storedValues);
        if (Object.keys(replacements).length > 0) {
          console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Storing what replaces the settings that no longer exist: ' + JSON.stringify(replacements));
          Object.assign(migratedValues, replacements);
        }
        SCHEMA_3_REMOVED_KEYS.forEach(function(key) {
          // The snapshot of settings schema 1 may hold a removed setting as well, which is not stored then
          delete migratedValues[key];
          if (storedValues[key] != null) {
            console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Removing the stored value of a setting that no longer exists: ' + key + ' = ' + JSON.stringify(storedValues[key]));
            removeData(key, null);
          }
        });
      }
      // Every existing install of an earlier settings schema keeps the defaults of settings schema 3 that changed, e.g.
      // 'Optimize game settings' off (schema3Snapshot())
      if (installSchema < 4) {
        const schema3Values = schema3Snapshot(storedValues);
        console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Existing install of settings schema ' + installSchema + ', storing the defaults of settings schema 3 that changed: ' + JSON.stringify(schema3Values));
        Object.assign(migratedValues, schema3Values);
      }
      // Settings schema 5 made Efficient the default of 'Surround audio quality', also for an existing install that
      // never chose a quality, so nothing is stored for it. One whose stream changes by it, 5.1 or 7.1 with the media
      // player of the TV, is told once, when the hosts show (needsSurroundQualityNotice() in tv_profile.js,
      // showSurroundQualityNotice()).
      if (needsSurroundQualityNotice(storedValues)) {
        console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Existing install of settings schema ' + installSchema + ' with ' + storedValues.audioConfig + ' and no stored surround audio quality, which is Efficient from now on instead of High: storing the notice about it.');
        migratedValues[SURROUND_QUALITY_NOTICE_KEY] = true;
      }
    }
    if (!isCurrentSchema) {
      migratedValues[SETTINGS_SCHEMA_KEY] = SETTINGS_SCHEMA_VERSION;
    }
    // Replace a stored 144 FPS, from the stored values as the snapshots above complete them, without a notice
    const frameRateValues = frameRateReplacements(Object.assign({}, storedValues, migratedValues), tvCapabilities, getActiveConnectionType());
    if (Object.keys(frameRateValues).length > 0) {
      console.log('%c[index.js, migrateSettingsSchema]', 'color: green;', 'Replacing the stored frame rate of ' + storedValues.frameRate + ' FPS, which the frame rate menu no longer offers: ' + JSON.stringify(frameRateValues));
      Object.assign(migratedValues, frameRateValues);
    }
    if (Object.keys(migratedValues).length > 0) {
      storeMultipleData(migratedValues, null);
    }
    // Load the settings right away: IndexedDB runs the reading transactions of the loaders only after the writing
    // transaction above, which was created before them on the same store, has finished, so they see the stored values
    callbackFunction();
  });
}

// Load the stored settings into the settings screen. A setting that isn't stored gets its default, which for the video
// settings are the optimal streaming settings for this TV and its network connection (deriveOptimalSettings() in
// tv_profile.js). The settings are requested in this order, and IndexedDB answers in the same order, which some of the
// defaults below rely on (e.g. the codec is loaded before HDR, and the resolution and frame rate before the bitrate).
function loadStoredSettings() {
  const optimalSettings = deriveOptimalSettings(tvCapabilities, getActiveConnectionType());

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored resolution preferences.');
  getData('resolution', function(previousValue) {
    if (previousValue.resolution != null) {
      var resWidth = parseInt(previousValue.resolution.split(':')[0], 10);
      if (resWidth > maxSupportedWidth) {
        previousValue.resolution = maxSupportedWidth >= 3840 ? '3840:2160' : '1920:1080';
        storeData('resolution', previousValue.resolution, null);
      }
      $('.videoResolutionMenu li').each(function() {
        if ($(this).data('value') === previousValue.resolution) {
          // Update the video resolution field based on the given value
          $('#selectResolution').text($(this).text()).attr('data-value', previousValue.resolution).data('value', previousValue.resolution);
        }
      });
    } else {
      // Set the default state to the highest resolution of the panel, up to 4K
      const optimalResolution = optimalSettings.resolution;
      const optimalResolutionItem = $('.videoResolutionMenu li[data-value="' + optimalResolution + '"]');
      $('#selectResolution').text(optimalResolutionItem.text()).attr('data-value', optimalResolution).data('value', optimalResolution);
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored unlockAllFps preferences.');
  getData('unlockAllFps', function(previousValue) {
    if (previousValue.unlockAllFps == null) {
      // Set the default state, which unlocks the higher frame rates only for a tested model whose panel shows them
      if (optimalSettings.unlockAllFps) {
        document.querySelector('#unlockAllFpsBtn').MaterialSwitch.on();
      } else {
        document.querySelector('#unlockAllFpsBtn').MaterialSwitch.off();
      }
    } else if (previousValue.unlockAllFps == false) {
      document.querySelector('#unlockAllFpsBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#unlockAllFpsBtn').MaterialSwitch.on();
    }
    // Handle the Unlocked FPS visibility based on switch state
    handleUnlockAllFps();
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored frameRate preferences.');
  getData('frameRate', function(previousValue) {
    // Set the default state to the optimal frame rate (60 FPS), which every frame rate menu offers
    const frameRate = previousValue.frameRate != null ? previousValue.frameRate : optimalSettings.frameRate;
    $('.videoFramerateMenu li').each(function() {
      if ($(this).data('value') === frameRate) {
        // Update the video frame rate field based on the given value
        $('#selectFramerate').text($(this).text()).attr('data-value', frameRate).data('value', frameRate);
      }
    });
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored bitrate preferences.');
  getData('bitrate', function(previousValue) {
    // Set the default state to the recommended bitrate for the resolution and frame rate loaded above and the network
    // connection of the TV, which is the optimal bitrate on a fresh install
    const defaultBitrate = recommendedBitrate(String($('#selectResolution').data('value')), $('#selectFramerate').data('value'), getActiveConnectionType(), tvCapabilities);
    $('#bitrateSlider')[0].MaterialSlider.change(previousValue.bitrate != null ? previousValue.bitrate : String(defaultBitrate));
    // Update the video bitrate field based on the given value
    $('#selectBitrate').html($('#bitrateSlider').val() + ' Mbps');
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored framePacing preferences.');
  getData('framePacing', function(previousValue) {
    if (previousValue.framePacing == null) {
      // Set the default state, which is on
      optimalSettings.framePacing ? document.querySelector('#framePacingBtn').MaterialSwitch.on() : document.querySelector('#framePacingBtn').MaterialSwitch.off();
    } else if (previousValue.framePacing == false) {
      document.querySelector('#framePacingBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#framePacingBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored ipAddressFieldMode preferences.');
  getData('ipAddressFieldMode', function(previousValue) {
    if (previousValue.ipAddressFieldMode == null) {
      document.querySelector('#ipAddressFieldModeBtn').MaterialSwitch.on(); // Set the default state
    } else if (previousValue.ipAddressFieldMode == false) {
      document.querySelector('#ipAddressFieldModeBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#ipAddressFieldModeBtn').MaterialSwitch.on();
    }
    // Handle the IP address field visibility based on switch state
    handleIpAddressFieldMode();
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored sortAppsList preferences.');
  getData('sortAppsList', function(previousValue) {
    // A to Z without a stored value, Z to A for the true that the switch of earlier versions stored
    showAppSortOrder(parseAppSortOrder(previousValue.sortAppsList));
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored optimizeGames preferences.');
  getData('optimizeGames', function(previousValue) {
    if (previousValue.optimizeGames == null) {
      // On by default since settings schema 4 (deriveOptimalSettings() in tv_profile.js); an install of an earlier
      // version stored its earlier default (off)
      if (optimalSettings.optimizeGames) {
        document.querySelector('#optimizeGamesBtn').MaterialSwitch.on();
      } else {
        document.querySelector('#optimizeGamesBtn').MaterialSwitch.off();
      }
    } else if (previousValue.optimizeGames == false) {
      document.querySelector('#optimizeGamesBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#optimizeGamesBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored rumbleFeedback preferences.');
  getData('rumbleFeedback', function(previousValue) {
    if (previousValue.rumbleFeedback == null) {
      // On by default since settings schema 3; an install of an earlier version stored its earlier default (off)
      document.querySelector('#rumbleFeedbackBtn').MaterialSwitch.on();
    } else if (previousValue.rumbleFeedback == false) {
      document.querySelector('#rumbleFeedbackBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#rumbleFeedbackBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored mouseEmulation preferences.');
  getData('mouseEmulation', function(previousValue) {
    if (previousValue.mouseEmulation == null) {
      document.querySelector('#mouseEmulationBtn').MaterialSwitch.off(); // Set the default state
    } else if (previousValue.mouseEmulation == false) {
      document.querySelector('#mouseEmulationBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#mouseEmulationBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored controllerMappings preferences.');
  getMultipleData(['controllerMappings', 'flipABfaceButtons', 'flipXYfaceButtons'], function(storedValues) {
    if (storedValues === null) {
      // Without the stored values, every button presses itself, and nothing is stored, so the next start reads them again
      console.warn('%c[index.js, loadUserDataCb]', 'color: green;', 'Warning: Failed to read the stored button mapping, so the buttons stay as printed.');
      buttonMappings = emptyButtonMappings();
    } else if (storedValues.controllerMappings != null) {
      buttonMappings = normalizeButtonMappings(storedValues.controllerMappings);
    } else {
      // The earlier switches 'Flip A/B face buttons' and 'Flip X/Y face buttons' become the mapping for every controller,
      // once (button_mapping.js)
      const flipAB = storedValues.flipABfaceButtons != null && storedValues.flipABfaceButtons != false;
      const flipXY = storedValues.flipXYfaceButtons != null && storedValues.flipXYfaceButtons != false;
      buttonMappings = migrateFaceButtonSwaps(flipAB, flipXY);
      if (flipAB || flipXY) {
        console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Moving the stored face button swaps into the button mapping: A/B ' + flipAB + ', X/Y ' + flipXY);
        storeData('controllerMappings', buttonMappings, null);
      }
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored controllerType preferences.');
  getData('controllerType', function(previousValue) {
    // Without a stored value (also one that can't be read), the menu keeps Auto
    if (previousValue.controllerType != null) {
      $('.controllerTypeMenu li').each(function() {
        if ($(this).data('value') === previousValue.controllerType) {
          // Update the controller type field based on the given value
          $('#selectControllerType').text($(this).text()).attr('data-value', previousValue.controllerType).data('value', previousValue.controllerType);
        }
      });
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored audioBackend preferences.');
  getData('audioBackend', function(previousValue) {
    if (previousValue.audioBackend != null) {
      $('.audioBackendMenu li').each(function() {
        if ($(this).data('value') === previousValue.audioBackend) {
          // Update the audio backend field based on the given value
          $('#selectAudioBackend').text($(this).text()).attr('data-value', previousValue.audioBackend).data('value', previousValue.audioBackend);
        }
      });
    }
    // Show the settings of the stored audio backend
    updateAudioBackendSettings();
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored audioConfig preferences.');
  getData('audioConfig', function(previousValue) {
    if (previousValue.audioConfig != null) {
      $('.audioConfigMenu li').each(function() {
        if ($(this).data('value') === previousValue.audioConfig) {
          // Update the audio configuration field based on the given value
          $('#selectAudio').text($(this).text()).attr('data-value', previousValue.audioConfig).data('value', previousValue.audioConfig);
        }
      });
    }
    // The surround audio quality shows with 5.1 and 7.1 only
    updateSurroundQualityOption();
  });

  // The surround audio quality: High or Efficient as stored, and Efficient, the default since settings schema 5, for an
  // install that stored none (loadedSurroundQuality() in tv_profile.js). An existing install whose surround stream
  // changes by that default is told once (checkSurroundQualityNotice()).
  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored surroundQuality preferences.');
  getData('surroundQuality', function(previousValue) {
    $('.surroundQualityMenu li').each(function() {
      const quality = loadedSurroundQuality(previousValue.surroundQuality);
      if ($(this).data('value') === quality) {
        $('#selectSurroundQuality').text($(this).text().trim()).attr('data-value', quality).data('value', quality);
      }
    });
  });
  checkSurroundQualityNotice();

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored audioSync preferences.');
  getData('audioSync', function(previousValue) {
    if (previousValue.audioSync == null) {
      document.querySelector('#audioSyncBtn').MaterialSwitch.off(); // Set the default state
    } else if (previousValue.audioSync == false) {
      document.querySelector('#audioSyncBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#audioSyncBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored audioJitter preferences.');
  getData('audioJitter', function(previousValue) {
    $('#jitterSlider')[0].MaterialSlider.change(previousValue.audioJitter != null ? previousValue.audioJitter : '100');
    // Update the audio jitter buffer field based on the given value
    $('#selectAudioJitter').html($('#jitterSlider').val() + ' ms');
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored audioClockSync preferences.');
  getData('audioClockSync', function(previousValue) {
    if (previousValue.audioClockSync == null) {
      document.querySelector('#audioClockSyncBtn').MaterialSwitch.off(); // Set the default state
    } else if (previousValue.audioClockSync == false) {
      document.querySelector('#audioClockSyncBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#audioClockSyncBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored playHostAudio preferences.');
  getData('playHostAudio', function(previousValue) {
    if (previousValue.playHostAudio == null) {
      document.querySelector('#playHostAudioBtn').MaterialSwitch.off(); // Set the default state
    } else if (previousValue.playHostAudio == false) {
      document.querySelector('#playHostAudioBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#playHostAudioBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored audioQos preferences.');
  getData('audioQos', function(previousValue) {
    if (previousValue.audioQos == null) {
      // On by default (an install of an earlier version stored none): the sound keeps the priority that every version
      // asked for on the local network
      document.querySelector('#audioQosBtn').MaterialSwitch.on();
    } else if (previousValue.audioQos == false) {
      document.querySelector('#audioQosBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#audioQosBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored videoQos preferences.');
  getData('videoQos', function(previousValue) {
    if (previousValue.videoQos == null) {
      // On by default (an install of an earlier version stored none): the picture keeps the priority that every version
      // asked for on the local network
      document.querySelector('#videoQosBtn').MaterialSwitch.on();
    } else if (previousValue.videoQos == false) {
      document.querySelector('#videoQosBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#videoQosBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored decryptHostAudio preferences.');
  getData('decryptHostAudio', function(previousValue) {
    if (previousValue.decryptHostAudio == null) {
      document.querySelector('#decryptHostAudioBtn').MaterialSwitch.off(); // Set the default state
    } else if (previousValue.decryptHostAudio == false) {
      document.querySelector('#decryptHostAudioBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#decryptHostAudioBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored videoCodec preferences.');
  getData('videoCodec', function(previousValue) {
    if (previousValue.videoCodec != null) {
      $('.videoCodecMenu li').each(function() {
        if ($(this).data('value') === previousValue.videoCodec) {
          // Update the video codec field based on the given value, without the note that the menu entry may have
          $('#selectCodec').text(getMenuItemLabel(this)).attr('data-value', previousValue.videoCodec).data('value', previousValue.videoCodec);
        }
      });
    } else {
      // Set the default state to HEVC, because Samsung TVs decode H.264 above 1080p only at level 5.1, which ends at
      // 1440p at 60 FPS or 4K at 30 FPS, and only where the TV decodes level 5.1 at all
      $('#selectCodec').text($('#hevc').text()).attr('data-value', optimalSettings.videoCodec).data('value', optimalSettings.videoCodec);
    }
    // Warn when a previously stored H.264 codec meets a resolution or frame rate that the TV may not decode with it, which
    // are restored before the codec
    warnH264();
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored hdrMode preferences.');
  getData('hdrMode', function(previousValue) {
    if (previousValue.hdrMode == null) {
      // Set the default state to HDR on HDR-capable TVs, matching the optimal streaming settings, unless the stored
      // codec is H.264, which has no HDR profile (the codec is restored before this, see the request order above)
      if (optimalSettings.hdrMode && $('#selectCodec').data('value') !== 'H264') {
        document.querySelector('#hdrModeBtn').MaterialSwitch.on();
      } else {
        document.querySelector('#hdrModeBtn').MaterialSwitch.off();
      }
    } else if (previousValue.hdrMode == false) {
      document.querySelector('#hdrModeBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#hdrModeBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored fullRange preferences.');
  getData('fullRange', function(previousValue) {
    if (previousValue.fullRange == null) {
      // Set the default state, which is the limited color range
      optimalSettings.fullRange ? document.querySelector('#fullRangeBtn').MaterialSwitch.on() : document.querySelector('#fullRangeBtn').MaterialSwitch.off();
    } else if (previousValue.fullRange == false) {
      document.querySelector('#fullRangeBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#fullRangeBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored gameMode preferences.');
  getData('gameMode', function(previousValue) {
    if (isGameModeUnavailable(tvCapabilities)) {
      // The WASM player says that it doesn't offer the Ultra Low Latency mode, so the stream uses the Low Latency mode
      // anyway: keep the switch off and disabled whatever is stored, and keep the stored value (see
      // detectWasmPlayerFeatures() in tv_profile.js)
      document.querySelector('#gameModeBtn').MaterialSwitch.off();
      document.querySelector('#gameModeBtn').MaterialSwitch.disable();
    } else if (previousValue.gameMode == null) {
      // Set the default state based on the Tizen platform version and the WASM player (see getGameModeDefault() in
      // tv_profile.js)
      if (optimalSettings.gameMode === false) {
        document.querySelector('#gameModeBtn').MaterialSwitch.off(); // Turn off for Tizen 9.0 and newer to avoid compatibility issues, and for Tizen 5.5 with a WASM player that offers the mode
      } else if (optimalSettings.gameMode === null) {
        document.querySelector('#gameModeBtn').MaterialSwitch.off(); // Turn off for Tizen 5.5 due to lack of support
        document.querySelector('#gameModeBtn').MaterialSwitch.disable(); // Disable the switch to prevent user interaction
      } else {
        document.querySelector('#gameModeBtn').MaterialSwitch.on(); // Turn on for compatible Tizen versions (e.g., 6.0, 6.5, 7.0, 8.0)
      }
    } else if (previousValue.gameMode == false) {
      document.querySelector('#gameModeBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#gameModeBtn').MaterialSwitch.on();
      // A switch stored on before an update of the TV to Tizen 9.0 or newer gets the compatibility warning once
      checkGameModeAfterTizenUpdate();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored refFrameInvalidation preferences.');
  getData('refFrameInvalidation', function(previousValue) {
    if (previousValue.refFrameInvalidation == null) {
      document.querySelector('#refFrameInvalidationBtn').MaterialSwitch.off(); // Set the default state
    } else if (previousValue.refFrameInvalidation == false) {
      document.querySelector('#refFrameInvalidationBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#refFrameInvalidationBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored hdrMetadata preferences.');
  getData('hdrMetadata', function(previousValue) {
    if (previousValue.hdrMetadata == null) {
      document.querySelector('#hdrMetadataBtn').MaterialSwitch.off(); // Set the default state
    } else if (previousValue.hdrMetadata == false) {
      document.querySelector('#hdrMetadataBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#hdrMetadataBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored disableWarnings preferences.');
  getData('disableWarnings', function(previousValue) {
    if (previousValue.disableWarnings == null) {
      document.querySelector('#disableWarningsBtn').MaterialSwitch.off(); // Set the default state
    } else if (previousValue.disableWarnings == false) {
      document.querySelector('#disableWarningsBtn').MaterialSwitch.off();
    } else {
      document.querySelector('#disableWarningsBtn').MaterialSwitch.on();
    }
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored performanceStats preferences.');
  getData('performanceStats', function(previousValue) {
    // Off without a stored value, Full for the true that the switch of earlier versions stored
    showPerformanceStatsLevel(parsePerformanceStatsLevel(previousValue.performanceStats));
  });

  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored statsPosition preferences.');
  getData('statsPosition', function(previousValue) {
    // Top left without a stored value
    showStatsPosition(parseStatsPosition(previousValue.statsPosition));
  });

  // Load whether the bitrate presets follow the video settings, as the last stored setting, whose log line tells the
  // tests that the stored settings are loaded
  console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Load stored autoAdjustBitrate preferences.');
  getData('autoAdjustBitrate', function(storedValue, isPresetStateReadFailed) {
    if (storedValue.autoAdjustBitrate != null) {
      autoAdjustBitrate = storedValue.autoAdjustBitrate == true;
      console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Auto adjust bitrate state: ' + autoAdjustBitrate);
      return;
    }
    // Without a stored value, decide once whether the bitrate presets follow the video settings. A fresh install has no
    // stored bitrate, so its recommended bitrate follows the resolution and frame rate until the user picks one by hand.
    // Otherwise (an update from a version without this setting, whose settings snapshot already stores the decision,
    // so this only remains as a fallback) the presets keep following the settings if the stored bitrate came from them
    // or the removed switch 'Optimize bitrate presets' is still stored on (followsBitratePresets() in tv_profile.js),
    // and a bitrate that was picked by hand or set by the optimal streaming settings is kept.
    getData('optimizeBitrate', function(storedOptimizeBitrate, isOptimizeReadFailed) {
      getData('bitrate', function(storedBitrate, isBitrateReadFailed) {
        getData('resolution', function(storedResolution, isResolutionReadFailed) {
          getData('frameRate', function(storedFramerate, isFramerateReadFailed) {
            // When one of the values can't be read, keep the bitrate for this start and decide again at the next one,
            // instead of storing a decision that a read error made, which could replace a stored preset state
            if (isPresetStateReadFailed || isOptimizeReadFailed || isBitrateReadFailed || isResolutionReadFailed || isFramerateReadFailed) {
              autoAdjustBitrate = false;
              console.warn('%c[index.js, loadUserDataCb]', 'color: green;', 'Warning: Auto adjust bitrate state not decided, since a stored value could not be read: ' + autoAdjustBitrate);
              return;
            }
            var followsPresets = storedBitrate.bitrate == null || followsBitratePresets({
              bitrate: storedBitrate.bitrate,
              resolution: storedResolution.resolution,
              frameRate: storedFramerate.frameRate,
              optimizeBitrate: storedOptimizeBitrate.optimizeBitrate,
            }, getActiveConnectionType());
            autoAdjustBitrate = followsPresets;
            storeData('autoAdjustBitrate', autoAdjustBitrate, null);
            console.log('%c[index.js, loadUserDataCb]', 'color: green;', 'Auto adjust bitrate state (first decision): ' + autoAdjustBitrate);
          });
        });
      });
    });
  });
}

// Stay on the loading screen with a message that says why the start can't go on, without the moving bar
function showStartupFailure(message) {
  $('#wasmSpinnerMessage').text(message);
  $('#wasmSpinner').addClass('startup-failed');
}

function loadHTTPCerts() {
  console.log('%c[index.js, loadHTTPCerts]', 'color: green;', 'Loading stored HTTP certificates...');
  openIndexDB(loadHTTPCertsCb);
}

function loadHTTPCertsCb() {
  console.log('%c[index.js, loadHTTPCertsCb]', 'color: green;', 'Load the HTTP certificate and unique ID if they are already available.');
  getData('cert', function(savedCert, isCertReadFailed) {
    if (savedCert.cert != null) { // We have a saved cert
      pairingCert = savedCert.cert;
    }

    getData('uniqueid', function(savedUniqueid, isUniqueidReadFailed) {
      // A certificate or unique ID that can't be read may still be stored, so it must not be replaced: a new certificate
      // would end the pairing with every host, and a new unique ID would make an existing install look like a fresh one
      // to the settings snapshot. So leave both as they are, stay on the loading screen, and read them again at the next
      // start.
      if (isCertReadFailed || isUniqueidReadFailed) {
        console.error('%c[index.js, loadHTTPCertsCb]', 'color: green;', 'Error: Failed to read the stored ' + (isCertReadFailed ? 'certificate' : 'unique ID') + ', so nothing is replaced and the app has to be restarted!');
        showStartupFailure(t('Unable to read the stored pairing data. Please restart Moonlight.'));
        return;
      }

      if (savedUniqueid && savedUniqueid.uniqueid != null) { // We have a saved uniqueid
        myUniqueid = savedUniqueid.uniqueid;
      } else {
        myUniqueid = uniqueid();
        // A new unique ID marks a fresh install, so store the current settings schema in the same transaction. The
        // settings snapshot (migrateSettingsSchema()) reads both together, so it never takes this install for an
        // existing one, even if this runs before it.
        const freshInstallData = { uniqueid: myUniqueid };
        freshInstallData[SETTINGS_SCHEMA_KEY] = SETTINGS_SCHEMA_VERSION;
        storeMultipleData(freshInstallData, null);
      }
      // The diagnostic log hides the unique ID wherever it appears from now on (diagnostics.js)
      if (typeof hideDiagnosticValue === 'function') {
        hideDiagnosticValue('uniqueid', myUniqueid);
      }

      // Hand the certificate to the HTTP code of the module, then show the hosts. A failure there stays on the
      // loading screen with a message: the app can't ask any host without it.
      var startHttp = function() {
        sendMessage('httpInit', [pairingCert.cert, pairingCert.privateKey, myUniqueid]).then(function(ret) {
          restoreUiAfterWasmLoad();
          loadStoredHosts();
        }, function(failedInit) {
          console.error('%c[index.js, loadHTTPCertsCb]', 'color: green;', 'Error: Failed HTTP initialization! Returned error was: ', failedInit + '!');
          showStartupFailure(t('The stored pairing certificate can\'t be used. Please restart Moonlight. If this message comes again, uninstall Moonlight before you install it again, which deletes its settings and pairings.'));
        });
      };

      if (!pairingCert) { // We couldn't load a cert. Let's attempt to generate a new one.
        console.warn('%c[index.js, loadHTTPCertsCb]', 'color: green;', 'Warning: Local certificate not found! Generating a new one...');
        sendMessage('makeCert', []).then(function(cert) {
          storeCertificate(cert);
          pairingCert = cert;
          console.info('%c[index.js, loadHTTPCertsCb]', 'color: green;', 'Generated new certificate: ', cert);
          startHttp();
        }, function(failedCert) {
          // Nothing was stored, so the next start makes a certificate again
          console.error('%c[index.js, loadHTTPCertsCb]', 'color: green;', 'Error: Failed to generate a new certificate! Returned error was: \n', failedCert + '!');
          showStartupFailure(t('Moonlight couldn\'t create its pairing certificate. Please restart Moonlight.'));
        });
      } else {
        startHttp();
      }
    });
  });
}

// Store a new pairing certificate. The start goes on in any case; a write that fails is logged, since the pairings made
// with this certificate end at the next start, which makes a new one (SEC-8).
function storeCertificate(cert) {
  storeData('cert', cert, null, function(error) {
    console.error('%c[index.js, storeCertificate]', 'color: green;', 'Error: Failed to store the new pairing certificate (' + error + '): the pairings of this start end at the next start of Moonlight.');
  });
}

// Load the hosts that the last session stored, once the HTTP code of the module has the certificate (loadHTTPCertsCb())
function loadStoredHosts() {
  // load previously connected hosts, which have been killed into an object, and revive them back into a class
  getData('hosts', function(previousValue) {
    hosts = keepValidStoredHosts(previousValue.hosts);
    for (var hostUID in hosts) { // Programmatically add each new host
      var revivedHost = new NvHTTP(hosts[hostUID].address, myUniqueid, hosts[hostUID].userEnteredAddress, hosts[hostUID].macAddress);
      Object.assign(revivedHost, hosts[hostUID]);
      revivedHost._memCachedApplist = null; // Prevent using the app list cache from a previous session
      revivedHost.httpPort = hosts[hostUID].httpPort || ((hosts[hostUID].httpsPort || 47984) + 5);
      revivedHost.httpsPort = hosts[hostUID].httpsPort || (revivedHost.httpPort - 5);
      revivedHost.externalPort = hosts[hostUID].externalPort || revivedHost.httpPort;
      revivedHost.serverUid = hosts[hostUID].serverUid;
      revivedHost.externalIP = hosts[hostUID].externalIP;
      // The diagnostic log hides the stored public address wherever it appears, e.g. in the URLs of the polls that
      // try it (diagnostics.js)
      if (typeof hideDiagnosticAddress === 'function') {
        hideDiagnosticAddress(revivedHost.externalIP);
      }
      revivedHost.hostname = hosts[hostUID].hostname;
      revivedHost.ppkstr = hosts[hostUID].ppkstr;
      revivedHost.autoWolEnabled = hosts[hostUID].autoWolEnabled || false;
      // The hosts are stored as they were (saveHosts()), but what the last session knew about the PC is out of date
      // now: a PC that is off now showed ONLINE (or Running, with the app it ran then) and a quick OK waited for its
      // app list, and a PC that was off then showed OFFLINE although it answers now. So its state is unknown (null,
      // no state on its card) until the first request of its polling ends (beginBackgroundPollingOfHost()), which
      // hostChosen() and the Smart Hub deep links wait for. The polls of the last session go as well: one that ran
      // while the hosts were saved left its callbacks stored as null, and pollServer() waited for that poll forever.
      revivedHost.online = null;
      revivedHost.currentGame = 0;
      revivedHost._pollCompletionCallbacks = [];
      revivedHost._consecutivePollFailures = 0;
      revivedHost._pollCount = 0;
      revivedHost.pinnedKeyMismatch = false;
      hosts[hostUID] = revivedHost;
      addHostToGrid(revivedHost);
    }
    isHostsLoaded = true;
    // Load stored preview app lists and update Smart Hub Preview tiles.
    // Using the persisted list avoids requiring live host connections at startup.
    getData('previewApps', function(storedPreview) {
      _previewApps = (storedPreview.previewApps != null) ? storedPreview.previewApps : {};
      normalizePreviewImageUris(_previewApps);
      updatePreviewData();
    });
    console.log('%c[index.js, loadHTTPCertsCb]', 'color: green;', 'Loading previously connected hosts...');
    discoverHostsAtStartup();
  });
}

// The stored hosts that the app takes over at its start: those stored under a unique ID that the app takes
// (isValidServerUid() in utils.js), with that kind of ID in the host as well. Up to 2.3.0 the app stored a host under
// whatever ID its device sent, e.g. one that matches other parts of the page as a selector. Such a host is left out
// with a line in the log, and the next save of the hosts drops it from the storage; its device is no longer listed,
// since its server info is ignored from now on (_parseServerInfo()). The result has only own properties with valid
// names, so the loops over the hosts and the lookups by ID find hosts and nothing else.
function keepValidStoredHosts(storedHosts) {
  var kept = {};
  if (storedHosts == null || typeof storedHosts !== 'object') {
    return kept;
  }
  Object.keys(storedHosts).forEach(function(hostUID) {
    var storedHost = storedHosts[hostUID];
    if (!isValidServerUid(hostUID) || storedHost == null || typeof storedHost !== 'object' || !isValidServerUid(storedHost.serverUid)) {
      console.warn('%c[index.js, keepValidStoredHosts]', 'color: green;', 'Warning: Leaving out a stored host whose unique ID isn\'t one that the app takes (1 to 64 letters, digits, dashes and underscores, and no name of a property of every object): ' +
        (storedHost && storedHost.hostname ? JSON.stringify(String(storedHost.hostname).slice(0, 40)) : 'no name') + '.');
      return;
    }
    kept[hostUID] = storedHost;
  });
  return kept;
}

// The host with the given unique ID, or undefined. hosts is a plain object, where a name such as 'constructor' or
// '__proto__' finds a property that every object has instead of a host, so only an ID that the app takes
// (isValidServerUid() in utils.js) is looked up, and only among the hosts themselves: the ID of a deep link comes from
// outside the app.
function getHostByUid(serverUid) {
  return isValidServerUid(serverUid) && Object.prototype.hasOwnProperty.call(hosts, serverUid) ? hosts[serverUid] : undefined;
}

// Whether the scan of the start may run and the polling of the hosts may resume after it: only while the hosts are
// shown, or are about to be shown because the app is still starting (restoreUiAfterWasmLoad()), and no stream starts or
// runs. The apps and the settings stop the polling, since it slows down the box art (showAppsMode()), and a scan of 254
// addresses during the start of a stream would choke the network stack of the TV.
function areHostsShownAtStartup() {
  return !isInGame && (!isStartupUiShown || $('#host-grid').is(':visible'));
}

// Whether a host answered at the public address of the household (externalIP) rather than at an address of the local
// network: a poll whose LAN address failed tries externalIP too (getServerAddressCandidates() in utils.js), and a
// router that forwards the ports to the PC and loops requests from the LAN back answers there, so the host was stored at
// that address. Only the scan finds the PC at its new LAN address again (moveKnownHostTo() in main.js). An address that
// the user entered counts as any other.
function isHostAtPublicAddress(host) {
  return !!host.externalIP && host.address === host.externalIP && host.address !== host.userEnteredAddress;
}

// Whether the scan of the start can be left out: at least one stored host is paired, and every stored host answered its
// first poll (online, also one that answered that it no longer accepts this TV) at its own address: one of the local
// network, or the one that the user entered (e.g. a DDNS name or a public address), not only the public address of the
// household that the app learned (isHostAtPublicAddress()). A host that didn't answer may be at a new address, which the
// scan finds, and so may one that answered only at that public address; without a paired host the user may still look
// for the PC to pair.
function isEveryStoredHostOnline() {
  var uids = Object.keys(hosts);
  return uids.length > 0 && uids.every(function(uid) {
    return hosts[uid].online === true && !isHostAtPublicAddress(hosts[uid]);
  }) && uids.some(function(uid) {
    return hosts[uid].paired === true;
  });
}

// Poll the known hosts and then scan the local network for new ones, once the stored hosts are loaded at startup.
// Returns a promise that resolves once the scan is done and the polling resumed. When the user left the hosts before
// the first polls ended (e.g. for the settings, or a Smart Hub tile opened a host), there is no scan at this start:
// Rescan network in the header of the hosts finds a new PC or a new address later. Since 2.3.5 the scan is also left
// out when every stored PC answered its first poll at its own address (not only at the public address of the household)
// and one of them is paired (isEveryStoredHostOnline()); Rescan network still scans whenever it is chosen. The scan of the start only logs that
// it runs, since nobody asked for it; the button shows its notices.
function discoverHostsAtStartup() {
  // Immediately start polling known hosts so they are ready for Smart Hub or instant clicks.
  // We wait for all known hosts to finish their initial ping before launching the subnet scanner
  // to guarantee that the 254 scanner requests don't choke the network stack and cause known hosts to timeout.
  return startPollingHosts().then(() => {
    if (typeof startSubnetScanner !== 'function' || !areHostsShownAtStartup()) {
      if (typeof startSubnetScanner === 'function') {
        console.log('%c[index.js, discoverHostsAtStartup]', 'color: green;', 'Not scanning the local network at this start, since the hosts are no longer shown.');
      }
      isSubnetScanFinished = true;
      return;
    }
    // Every stored PC answered its first poll at an address of the local network, and at least one of them is paired:
    // the start has what it needs, and the scan (254 requests) would only find a PC that the app doesn't know yet,
    // which Rescan network does
    if (isEveryStoredHostOnline()) {
      console.log('%c[index.js, discoverHostsAtStartup]', 'color: green;', 'Not scanning the local network at this start, since every stored PC answered and one of them is paired. Rescan network looks for other PCs.');
      isSubnetScanFinished = true;
      return;
    }
    console.log('%c[index.js, discoverHostsAtStartup]', 'color: green;', 'Scanning the local network for new PCs...');
    // Stop background polling while sweeping the subnet to prevent network exhaustion
    stopPollingHosts();
    const resumePolling = () => {
      isSubnetScanFinished = true;
      console.log('%c[index.js, discoverHostsAtStartup]', 'color: green;', 'Finished scanning the local network.');
      // Opening a host or the settings meanwhile stopped the polling, which stays stopped there, and so does the Wake
      // PC dialog, which polls its host itself and resumes the polling once it closes (autoWolDialog())
      if (areHostsShownAtStartup() && !wolDialogWait) {
        startPollingHosts();
      }
    };
    return startSubnetScanner().then(resumePolling, resumePolling);
  });
}

// Point the stored Smart Hub tiles at the box art server of this build, since tiles saved by an earlier build still
// use the port of the regular Moonlight app (8888), whose server then answers for them or nothing does
function normalizePreviewImageUris(previewApps) {
  Object.keys(previewApps).forEach(function(serverUid) {
    var entry = previewApps[serverUid];
    (entry && entry.apps || []).forEach(function(app) {
      if (typeof app.imageUri === 'string') {
        app.imageUri = app.imageUri.replace(/:\d+\/preview-/, ':' + SMART_HUB_PREVIEW_PORT + '/preview-');
      }
    });
  });
}

// Whether a Smart Hub deep link may go on with the host: once it is online, or offline after the scan at startup ended,
// which may still find it at a new address. A stored host is neither until its first poll ended (online null,
// loadHTTPCertsCb()), so the deep link waits for that and doesn't go on with the state of the last session.
function isHostReadyForDeepLink(host) {
  return !!host && (host.online === true || (host.online === false && isSubnetScanFinished));
}

// Navigates to a specific host once it has been loaded and becomes available.
// Polls the hosts object at 1-second intervals for up to 30 seconds.
function waitForHostAndNavigate(serverUid) {
  var attempts = 0;
  var interval = setInterval(function() {
    attempts++;
    var host = getHostByUid(serverUid);
    
    if (isHostReadyForDeepLink(host)) {
      clearInterval(interval);
      console.log('%c[index.js, waitForHostAndNavigate]', 'color: green;', 'Host found for deep link, navigating: ' + serverUid);
      hostChosen(host);
    } else if (!host && isHostsLoaded) {
      clearInterval(interval);
      console.warn('%c[index.js, waitForHostAndNavigate]', 'color: orange;', 'Host ' + serverUid + ' no longer exists in Moonlight.');
      snackbarLogLong('The selected PC is no longer available in Moonlight.');
      if (typeof updatePreviewData === 'function') updatePreviewData();
    } else if (attempts > 30) {
      clearInterval(interval);
      console.warn('%c[index.js, waitForHostAndNavigate]', 'color: orange;', 'Warning: Timed out waiting for host ' + serverUid + ' to load.');
      if (host) hostChosen(host); // Fallback to trigger offline error or Auto WOL (or to wait for a host that has not answered yet)
    }
  }, 1000);
}

// Navigates to a specific app on a host from a Smart Hub Preview deep link.
// Waits for the host to load, then checks availability and whether the app still exists.
// - If the host is offline: removes it from preview and returns to the Moonlight home screen.
// - If the app no longer exists on the server: connects to the host and shows the current app list.
// - If the app exists: connects to the host and navigates directly to the app list.
function waitForHostAndNavigateToApp(serverUid, appId) {
  var attempts = 0;
  var interval = setInterval(function() {
    attempts++;
    var host = getHostByUid(serverUid);

    if (isHostReadyForDeepLink(host)) {
      clearInterval(interval);
      console.log('%c[index.js, waitForHostAndNavigateToApp]', 'color: green;', 'Host found for deep link, checking availability: ' + serverUid);

      // Check whether the host is online before trying to connect
      if (host.online === false) {
        hostChosen(host, function() {
          // Success callback: The host is now online. Retry the deep link navigation.
          waitForHostAndNavigateToApp(serverUid, appId);
        });
        return;
      }

      // Host is online: check whether the requested app still exists
      host.getAppListWithCacheFlush().then(function(appList) {
        if (_isSmartHubSupported) {
          // Update the preview with the latest app list from this successful connection, keeping the images of the
          // earlier tiles
          _previewApps[serverUid] = {
            hostname: host.hostname,
            address: host.address,
            apps: buildPreviewApps(serverUid, appList)
          };
          savePreviewApps();
          updatePreviewData();
        }

        var appExists = appList.some(function(app) {
          return app.id === appId;
        });
        if (appExists) {
          // App still exists: connect, show the app list, and auto-launch the app
          console.log('%c[index.js, waitForHostAndNavigateToApp]', 'color: green;', 'App ' + appId + ' found, launching app from deep link.');
          hostChosen(host);
          // Wait for the app list to render, then scroll to the app and launch it automatically.
          // This ensures the app list is in the navigation stack so Back returns correctly:
          // streaming session → app list → Moonlight home screen.
          var gameStartAttempts = 0;
          var gameStartInterval = setInterval(function() {
            gameStartAttempts++;
            var gameContainer = document.getElementById('game-container-' + appId);
            if (isInGame) {
              // A stream started in the meantime
              clearInterval(gameStartInterval);
            } else if (gameContainer) {
              clearInterval(gameStartInterval);
              gameContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
              startGame(host, appId);
            } else if (gameStartAttempts > 30) {
              clearInterval(gameStartInterval);
              console.warn('%c[index.js, waitForHostAndNavigateToApp]', 'color: orange;', 'Warning: Timed out waiting for game container for app ' + appId + ' to appear.');
            }
          }, 200);
        } else {
          // App no longer exists: connect to host and show the current app list
          console.warn('%c[index.js, waitForHostAndNavigateToApp]', 'color: orange;', 'App ' + appId + ' not found on host, showing current app list.');
          snackbarLogLong('The selected app is no longer available on this PC. Showing the current app list.');
          hostChosen(host);
        }
      }, function() {
        // Could not fetch app list (host may have gone offline during the check)
        hostChosen(host);
      });
    } else if (!host && isHostsLoaded) {
      clearInterval(interval);
      console.warn('%c[index.js, waitForHostAndNavigateToApp]', 'color: orange;', 'Host ' + serverUid + ' no longer exists in Moonlight.');
      snackbarLogLong('The selected PC is no longer available in Moonlight.');
      if (typeof updatePreviewData === 'function') updatePreviewData();
    } else if (attempts > 30) { // 30s timeout
      clearInterval(interval);
      console.warn('%c[index.js, waitForHostAndNavigateToApp]', 'color: orange;', 'Warning: Timed out waiting for host ' + serverUid + ' to load.');
      if (host) hostChosen(host); // Fallback to trigger offline error or Auto WOL (or to wait for a host that has not answered yet)
    }
  }, 1000);
}

// Handles deep link navigation when the app is launched from a Smart Hub Preview tile.
// Reads the PAYLOAD from AppControl data and navigates to the appropriate host and app.
function handleDeepLink() {
  if (!_isSmartHubSupported) {
    return;
  }
  try {
    var reqAppControl = tizen.application.getCurrentApplication().getRequestedAppControl();
    if (!reqAppControl) {
      console.warn('%c[index.js, handleDeepLink]', 'color: green;', 'Warning: No requested app control found, skipping deep link handling!');
      return;
    }

    var appControlData = reqAppControl.appControl.data;
    console.log('%c[index.js, handleDeepLink]', 'color: green;', 'App control data: ' + JSON.stringify(appControlData));

    for (var i = 0; i < appControlData.length; i++) {
      if (appControlData[i].key === 'PAYLOAD') {
        var payload = JSON.parse(appControlData[i].value[0]);
        var actionData = JSON.parse(payload.values);
        console.log('%c[index.js, handleDeepLink]', 'color: green;', 'Deep link action data: ', actionData);

        // Ignore the deep link while a stream is starting or running, which would otherwise start a second session
        // on top of it. Only a tile of a different app gets a hint, since the running one is already on screen.
        if (isInGame) {
          console.warn('%c[index.js, handleDeepLink]', 'color: green;', 'Warning: Ignoring the deep link while a stream is active.');
          var streamServerUid = streamLaunchHost ? streamLaunchHost.serverUid : null;
          var isOtherApp = actionData.serverUid !== streamServerUid ||
            (actionData.appId !== null && actionData.appId !== undefined && String(actionData.appId) !== String(localStorage.getItem('lastOpenedApp_' + streamServerUid)));
          if (isOtherApp) {
            snackbarLogLong('Stop the current stream first (RED button).');
          }
          break;
        }

        if (actionData.serverUid && actionData.appId !== null && actionData.appId !== undefined) {
          // App-level deep link from a preview tile: navigate to the specific host and app
          waitForHostAndNavigateToApp(actionData.serverUid, actionData.appId);
        } else if (actionData.serverUid) {
          // Host-level deep link: navigate to the host's app list
          waitForHostAndNavigate(actionData.serverUid);
        }
        break;
      }
    }
  } catch (e) {
    console.error('%c[index.js, handleDeepLink]', 'color: green;', 'Error: No deep link or error processing it: ' + e.message);
  }
}

// Builds Smart Hub Preview tiles from the cached per-host app lists and sends the
// preview data to the background service, which calls webapis.preview.setPreviewData().
// The webapis.preview API is only accessible from within a Tizen background service.
// The preview is populated only from successfully connected hosts (stored in _previewApps).
function updatePreviewData() {
  try {
    var packageId = tizen.application.getCurrentApplication().appInfo.packageId;
    if (!_isSmartHubSupported) {
      console.log('%c[index.js, updatePreviewData]', 'color: green;', 'Smart Hub Preview is not supported on this device. Skipping!');
      return;
    }

    // Build one section per host that has a cached app list
    // Smart Hub supports a maximum of 40 tiles across all sections
    var sections = [];
    var totalTiles = 0;
    var SMART_HUB_MAX_TILES = 40;
    Object.keys(_previewApps).forEach(function(serverUid) {
      var entry = _previewApps[serverUid];
      if (!entry || !entry.apps || entry.apps.length === 0) {
        console.error('%c[index.js, updatePreviewData]', 'color: green;', 'Error: No apps found for host ' + serverUid);
        return;
      }

      // Stop adding sections once the Smart Hub tile limit is reached
      if (totalTiles >= SMART_HUB_MAX_TILES) {
        return;
      }

      // Only include as many apps as can fit within the remaining tile limit, without the apps that the user hid and
      // with the favorites first (menus.js)
      var remainingTiles = SMART_HUB_MAX_TILES - totalTiles;
      var hiddenApps = loadHiddenApps(serverUid);
      // ('host' keeps the order of the stored list)
      var apps = orderAppList(entry.apps.filter(function(app) {
        return !isAppHidden(hiddenApps, app);
      }), 'host', loadFavoriteApps(serverUid), []).slice(0, remainingTiles);

      // Create a tile for each app in the host's app list, including the title, subtitle, and action data
      var tiles = apps.map(function(app, index) {
        // Each tile object accepts a `position` attribute. By explicitly setting
        // the global position, we override the native behavior and enforce our
        // custom sorting (the favorites first, then the setting 'Sort the list of apps').
        var tile = {
          title: app.title,
          subtitle: entry.hostname,
          action_data: JSON.stringify({
            serverUid: serverUid, address: entry.address, appId: app.id
          }),
          is_playable: true,
          position: totalTiles + index
        };
        if (app.imageUri) {
          tile.image_url = app.imageUri;
        }
        if (app.txtPath) {
          tile.txtPath = app.txtPath;
        }
        return tile;
      });

      // Update the total tile count after adding this host's tiles
      totalTiles += tiles.length;

      // Only add the section if it contains tiles
      if (tiles.length > 0) {
        sections.push({
          title: entry.hostname, tiles: tiles
        });
      }
    });

    if (sections.length === 0) {
      console.log('%c[index.js, updatePreviewData]', 'color: green;', 'No preview app data found, clearing Smart Hub Preview.');
    }

    var previewData = {
      sections: sections
    };
    var serviceId = packageId + '.service';

    console.log('%c[index.js, updatePreviewData]', 'color: green;', 'Launching Smart Hub service with preview data: ', previewData);

    // Set up local message port to receive responses from the service
    if (_smartHubLocalMessagePort && _smartHubMessagePortListener !== null) {
      try {
        _smartHubLocalMessagePort.removeMessagePortListener(_smartHubMessagePortListener);
      } catch (e) {
        // Ignore listener removal errors
        console.error('%c[index.js, updatePreviewData]', 'color: green;', 'Error removing previous Smart Hub message port listener: ' + e.message);
      }
    }
    _smartHubLocalMessagePort = tizen.messageport.requestLocalMessagePort(packageId);
    _smartHubMessagePortListener = _smartHubLocalMessagePort.addMessagePortListener(function(uiData) {
      console.log('%c[index.js, updatePreviewData]', 'color: green;', 'Received from Smart Hub service: ' + uiData[0].value);
      if (uiData[0].value === 'Service stopping...' || uiData[0].value === 'Service exiting...') {
        try {
          _smartHubLocalMessagePort.removeMessagePortListener(_smartHubMessagePortListener);
          _smartHubMessagePortListener = null;
        } catch (e) {
          // Ignore listener removal errors
          console.error('%c[index.js, updatePreviewData]', 'color: green;', 'Error removing Smart Hub message port listener: ' + e.message);
        }
      }
    });

    // Launch the background service with the preview data via AppControl
    tizen.application.launchAppControl(
      new tizen.ApplicationControl(
        'http://tizen.org/appcontrol/operation/pick', null, 'image/jpeg', null,
        [new tizen.ApplicationControlData('Preview', [JSON.stringify(previewData)])]
      ),
      serviceId, function() {
        console.log('%c[index.js, updatePreviewData]', 'color: green;', 'Preview data sent to service: ' + serviceId);
      }, function(err) {
        console.error('%c[index.js, updatePreviewData]', 'color: green;', 'Failed to launch Smart Hub service: ' + err.message);
      }
    );
  } catch (e) {
    console.error('%c[index.js, updatePreviewData]', 'color: green;', 'Error while updating Smart Hub preview data: ' + e.message);
  }
}

// Why the Smart Hub service of the app (res/service) isn't started at all on this TV, or null when it may be asked.
// Samsung lists the TVs of 2016 to 2021 for the Preview tiles, which are Tizen 5.5 and 6.0 among the TVs that the app
// installs on (SMART_HUB_PREVIEW_MAX_TIZEN), and reports on Tizen 9 and 10 say that a background web service of an app
// may not start there at all, so that the probe would never get an answer. A TV that says that it has no web services
// (http://tizen.org/feature/web.service) can't run the service either. A version that can't be read and a feature that
// the TV doesn't know leave the decision to the service, as before.
function smartHubServiceSkipReason() {
  if (parseFloat(platformVer) > SMART_HUB_PREVIEW_MAX_TIZEN) {
    return 'Tizen ' + platformVer + ' has no Preview tiles, which exist up to Tizen ' + SMART_HUB_PREVIEW_MAX_TIZEN.toFixed(1);
  }
  try {
    if (tizen.systeminfo.getCapability('http://tizen.org/feature/web.service') === false) {
      return 'the TV reports no web services (http://tizen.org/feature/web.service)';
    }
  } catch (e) {
    console.log('%c[index.js, smartHubServiceSkipReason]', 'color: green;', 'The TV did not say whether it has web services, so the Smart Hub service is asked: ' + e.message);
  }
  return null;
}

// Find out once whether the Smart Hub service of the app (res/service) can show the Preview tiles, and keep its answer
// in localStorage (SMART_HUB_SUPPORT_KEY). Only a real answer of the service is kept: a launch of the service that fails
// or throws can be passing (e.g. right after the install), so the next start asks again instead of turning the tiles off
// for good. A TV without the tiles or without web services (smartHubServiceSkipReason()) doesn't start the service at
// all, whatever an earlier start stored. The probe gives up after SMART_HUB_PROBE_TIMEOUT_MS, so that the start goes on
// (handleDeepLink() and its appcontrol listener wait for it) when the service never answers. An answer that comes later
// is still stored for the next start, but changes nothing in this one, whose box art and tiles have taken their way.
function probeSmartHubSupport() {
  return new Promise(function(resolve) {
    // Forget the answer under the key of 2.1.0 and earlier, which also stored 'false' after a single failed launch of the
    // service, so that every install asks the service once more
    localStorage.removeItem(LEGACY_SMART_HUB_SUPPORT_KEY);
    var skipReason = smartHubServiceSkipReason();
    if (skipReason) {
      _isSmartHubSupported = false;
      console.log('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Not starting the Smart Hub service, so no Preview tiles: ' + skipReason + '.');
      resolve();
      return;
    }
    // Check localStorage cache first
    var cached = localStorage.getItem(SMART_HUB_SUPPORT_KEY);
    if (cached !== null) {
      _isSmartHubSupported = cached === 'true';
      console.log('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Smart Hub support (cached): ' + _isSmartHubSupported);
      resolve();
      return;
    }

    // First launch: probe the service
    var packageId = tizen.application.getCurrentApplication().appInfo.packageId;
    var serviceId = packageId + '.service';
    var isSettled = false;
    var probeTimer = null;
    // End the probe for this start once: with the answer, a failed launch or the timeout, whichever comes first
    var settle = function(isSupported) {
      if (isSettled) {
        return false;
      }
      isSettled = true;
      clearTimeout(probeTimer);
      _isSmartHubSupported = isSupported;
      resolve();
      return true;
    };
    
    try {
      var probePort = tizen.messageport.requestLocalMessagePort(packageId);
      var removeProbeListener = function() {
        try {
          probePort.removeMessagePortListener(probeListener);
        } catch(e) {
          console.error('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Error removing Smart Hub probe listener: ' + e.message);
        }
      };
      var probeListener = probePort.addMessagePortListener(function(data) {
        var key = data[0].key;
        if (key !== 'PROBE') {
          return;
        }
        
        var value = data[0].value;
        var isSupported = (value === 'SMART_HUB_SUPPORTED');
        localStorage.setItem(SMART_HUB_SUPPORT_KEY, String(isSupported));
        if (settle(isSupported)) {
          console.log('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Smart Hub support (probed): ' + isSupported);
        } else {
          console.log('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Smart Hub support (probed after the timeout, used from the next start): ' + isSupported);
        }
        removeProbeListener();
      });

      // Give up after the timeout: no tiles at this start, and the next start asks again unless a late answer is stored.
      // The listener stays for that answer.
      probeTimer = setTimeout(function() {
        if (settle(false)) {
          console.warn('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Warning: The Smart Hub service did not answer the probe within ' +
            (SMART_HUB_PROBE_TIMEOUT_MS / 1000) + ' s, so this start has no Preview tiles and the next start asks again.');
        }
      }, SMART_HUB_PROBE_TIMEOUT_MS);

      // Launch service with Probe request
      tizen.application.launchAppControl(
        new tizen.ApplicationControl(
          'http://tizen.org/appcontrol/operation/pick', null, null, null,
          [new tizen.ApplicationControlData('Probe', ['check'])]
        ),
        serviceId, function() {
          console.log('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Probe sent to service.');
        }, function(err) {
          // Service launch failed: no tiles at this start, and the next start asks again
          console.warn('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Probe failed, asking again at the next start: ' + err.message);
          settle(false);
          removeProbeListener();
        }
      );
    } catch (e) {
      // No tiles at this start, and the next start asks again
      console.warn('%c[index.js, probeSmartHubSupport]', 'color: green;', 'Error probing Smart Hub support, asking again at the next start: ' + e.message);
      settle(false);
    }
  });
}

function onWindowLoad() {
  console.log('%c[index.js, onWindowLoad]', 'color: green;', 'Moonlight\'s main window loaded.');

  initSamsungKeys();
  initSpecialKeys();
  loadUserData();

  probeSmartHubSupport().then(function() {
    // Handle deep links from Smart Hub Preview tile clicks (initial launch)
    handleDeepLink();
    // Also handle deep links when the app is brought to the foreground via Smart Hub
    window.addEventListener('appcontrol', handleDeepLink);
  });
}

window.onload = onWindowLoad;

// Log when the app is hidden and shown again (Home key, another app, input switch), with the stream state and how long
// it was hidden, and end a stream that keeps running in the background. Such a stream keeps the network busy (the host
// keeps sending 100+ Mbps), and the TV can hang when another app then starts its own video. Whether overlays of the TV
// such as the quick settings hide the app isn't known, so a hidden app alone doesn't end the stream at once:
// - a stream that is still connecting ends at once, since it has nothing to show yet,
// - a stream whose video track the TV closed for a reason other than a suspension (which only says that the app is
//   hidden) ends at once, since the TV took the video away from it,
// - any other stream ends once the app stayed hidden for BACKGROUND_STREAM_STOP_DELAY_MS.
// The game keeps running on the host, so selecting it again resumes it. The overlay counts how often the app was hidden
// during the stream and how often the TV closed its video, so a test can show what the quick settings do. While hidden,
// the controllers are paused for the PC as in the Stream Menu.
var BACKGROUND_STREAM_STOP_DELAY_MS = 60000;
var EMSS_CLOSE_REASON_SOURCE_SUSPENDED = 3;
var pageHiddenSince = 0;
var isStreamStoppedInBackground = false;
var isStreamConnected = false; // Whether the connection of the stream is established, see messages.js
var isStreamVideoTrackClosed = false; // Whether the TV closed the video track of the running stream, see messages.js
var streamVideoTrackCloseReason = -1;
var streamHiddenCount = 0;
var streamVideoTrackCloseCount = 0;
var backgroundStreamStopTimer = null;

// End the stream if it's still running while the app is hidden
function endStreamInBackground(reason) {
  clearTimeout(backgroundStreamStopTimer);
  backgroundStreamStopTimer = null;
  if (isInGame !== true || document.visibilityState !== 'hidden') {
    return;
  }
  console.log('%c[index.js, endStreamInBackground]', 'color: green;', 'Ending the stream, since Moonlight is in the background (' + reason + ').');
  // Moonlight says when it shows again that the game can be resumed, but not after 'Shut down or restart the PC' sent
  // its command: the end then goes to the PC list, which quits the app and says when the PC goes off, as at the end by
  // the TV a moment later, and a start to the PC is refused until then (menus.js)
  isStreamStoppedInBackground = !(typeof isPcPowerCommandSent === 'function' && isPcPowerCommandSent());
  try {
    if (wasmSessionStarted) {
      // A power command that is being typed stops, and closes the Run dialog of the PC; one that was sent stays, and the
      // end of the stream quits the app on the PC all the same (menus.js)
      if (typeof stopPcPowerCommandForTvStop === 'function') {
        stopPcPowerCommandForTvStop();
      }
      Module.stopStream();
    } else {
      cancelStreamLaunch();
    }
  } catch (error) {
    console.error('%c[index.js, endStreamInBackground]', 'color: green;', 'Error: Failed to end the stream: ' + error);
  }
}

// Called by messages.js when the TV closes or reopens the video track of the running stream
function onStreamVideoTrackStateChanged(closed, reason) {
  isStreamVideoTrackClosed = closed;
  if (!closed) {
    return;
  }
  streamVideoTrackCloseCount++;
  streamVideoTrackCloseReason = reason;
  if (reason !== EMSS_CLOSE_REASON_SOURCE_SUSPENDED) {
    // Act after the media callback of the WASM module that reported it has returned
    setTimeout(function() {
      endStreamInBackground('the TV closed the video of the stream, reason ' + reason);
    }, 0);
  }
}

// Return the overlay line about the stream in the background, once the app was hidden or the TV closed the video
function getBackgroundStatsLine() {
  if (isInGame !== true || (streamHiddenCount === 0 && streamVideoTrackCloseCount === 0)) {
    return '';
  }
  return t('Moonlight hidden during the stream: %1$s times, video closed by the TV: %2$s times (last reason %3$s)',
    String(streamHiddenCount), String(streamVideoTrackCloseCount), String(streamVideoTrackCloseReason));
}

// Tell the WebAssembly module whether the page is hidden during a stream, so that the controllers stay away from the PC
// meanwhile, whatever the browser reports for them in a hidden page (setStreamPageHidden() in wasm/gamepad.cpp). Each
// stream starts with the page shown.
function setStreamControllersHidden(hidden) {
  try {
    if (typeof Module !== 'undefined' && typeof Module.setStreamPageHidden === 'function') {
      Module.setStreamPageHidden(hidden);
    }
  } catch (error) {
    console.error('%c[index.js, setStreamControllersHidden]', 'color: green;', 'Error: Failed to tell the module that the page is ' + (hidden ? 'hidden' : 'shown') + ': ' + error);
  }
}

document.addEventListener('visibilitychange', function() {
  var details = 'The page is now ' + document.visibilityState + ' (stream active: ' + isInGame + ')';
  if (document.visibilityState === 'hidden') {
    pageHiddenSince = Date.now();
  } else if (pageHiddenSince !== 0) {
    details += ' after being hidden for ' + (Date.now() - pageHiddenSince) + ' ms';
    pageHiddenSince = 0;
  }
  console.log('%c[index.js, visibilitychange]', 'color: green;', details + '.');

  if (document.visibilityState === 'hidden' && isInGame !== true) {
    // A start can still be on its way to the stream view (the server info refresh of startGame, the delayed start
    // after quitting another app, a deep link). Invalidate it, so that it can't start a stream in the background.
    streamLaunchId++;
    try {
      stopAudioScheduler();
    } catch (error) {
      console.error('%c[index.js, visibilitychange]', 'color: green;', 'Error: Failed to stop the audio scheduler: ' + error);
    }
  } else if (document.visibilityState === 'hidden') {
    streamHiddenCount++;
    setStreamControllersHidden(true);
    if (!wasmSessionStarted || !isStreamConnected) {
      endStreamInBackground('the stream was still starting');
    } else if (isStreamVideoTrackClosed && streamVideoTrackCloseReason !== EMSS_CLOSE_REASON_SOURCE_SUSPENDED) {
      endStreamInBackground('the TV closed the video of the stream, reason ' + streamVideoTrackCloseReason);
    } else {
      clearTimeout(backgroundStreamStopTimer);
      backgroundStreamStopTimer = setTimeout(function() {
        endStreamInBackground('hidden for ' + (BACKGROUND_STREAM_STOP_DELAY_MS / 1000) + ' s');
      }, BACKGROUND_STREAM_STOP_DELAY_MS);
    }
  } else if (document.visibilityState === 'visible') {
    clearTimeout(backgroundStreamStopTimer);
    backgroundStreamStopTimer = null;
    setStreamControllersHidden(false);
    if (isStreamStoppedInBackground) {
      isStreamStoppedInBackground = false;
      snackbarLogLong('The stream was ended because Moonlight went to the background. Select the game to resume it.');
    }
  }
});

// Tell the user once per controller (by its id) after the app started when a gamepad reports no standard layout. The
// browser then exposes the raw layout of the controller driver, and the menus and the stream, which expect the standard
// layout, may map its buttons and sticks wrongly: e.g. an 8BitDo controller in D-input mode, or a newer controller on a
// TV whose browser engine predates the mapping of that controller.
function showNonStandardGamepadNotice(gamepadInfo) {
  if (gamepadInfo.mapping === 'standard' || nonStandardGamepadNotices.has(gamepadInfo.id)) {
    return;
  }
  nonStandardGamepadNotices.add(gamepadInfo.id);
  console.warn('%c[index.js, showNonStandardGamepadNotice]', 'color: green;', 'Warning: Gamepad ' + gamepadInfo.index + ' reports a non-standard layout (mapping="' + gamepadInfo.mapping + '"), so its buttons may be mapped wrongly.');
  snackbarLogLong('Controller %1$s (%2$s) has a non-standard button layout, so some buttons may be wrong. Try its XInput or Xbox mode, or another connection.',
    gamepadInfo.index, gamepadInfo.name ? gamepadInfo.name : t('Unknown'));
}

// Gamepad connected events
window.addEventListener('gamepadconnected', function(e) {
  const connectedGamepad = e.gamepad;
  const gamepadIndex = connectedGamepad.index;
  const gamepadInfo = Controller.describeGamepad(connectedGamepad);
  const rumbleFeedbackSwitch = document.getElementById('rumbleFeedbackSwitch');
  // Log what the gamepad reports as separate fields, so a support log shows which controller it is, how the browser maps
  // it and which controller type Auto detects for it (the 'Controller type sent to the PC' setting can override what the
  // stream announces, which the log of the stream names)
  console.log('%c[index.js, gamepadconnected]', 'color: green;', 'Gamepad ' + gamepadIndex + ' connected: ' + Controller.formatGamepadInfo(gamepadInfo), connectedGamepad);
  snackbarLog('Controller %1$s (%2$s) has been connected.', gamepadIndex, gamepadInfo.name ? gamepadInfo.name : t('Unknown'));
  showNonStandardGamepadNotice(gamepadInfo);
  // Check if the rumble feedback switch is checked
  if (rumbleFeedbackSwitch && rumbleFeedbackSwitch.checked) {
    // Play a short rumble on the connected gamepad, or tell once that it can't rumble
    console.log('%c[index.js, gamepadconnected]', 'color: green;', 'Playing rumble on the connected gamepad ' + gamepadIndex + '...');
    Rumble.test(connectedGamepad);
  }
  // List the gamepad in System information. While streaming it is hidden, and the About settings refresh it when they open.
  if (!isInGame) {
    loadSystemInfo();
  }
});

// Gamepad disconnected events
window.addEventListener('gamepaddisconnected', function(e) {
  const disconnectedGamepad = e.gamepad;
  const gamepadIndex = disconnectedGamepad.index;
  console.log('%c[index.js, gamepaddisconnected]', 'color: green;', 'Gamepad ' + gamepadIndex + ' disconnected: ' + Controller.formatGamepadInfo(Controller.describeGamepad(disconnectedGamepad)), disconnectedGamepad);
  snackbarLog('Controller %1$s (%2$s) has been disconnected.', gamepadIndex, Controller.describeGamepad(disconnectedGamepad).name || t('Unknown'));
  console.warn('%c[index.js, gamepaddisconnected]', 'color: green;', 'Warning: Lost connection to gamepad ' + gamepadIndex + '. Please reconnect your gamepad!');
  // Stop replaying a rumble for the slot, so that the next gamepad in it doesn't start rumbling
  Rumble.stop(gamepadIndex);
  // Remove the gamepad from System information
  if (!isInGame) {
    loadSystemInfo();
  }
});

// A controller that reports a timestamp of 0 (Tizen 5.5) counts only once its input changed (Controller.isRealGamepad()
// in gamepad.js), which comes after its gamepadconnected event or without one. Then list it where the UI lists the
// controllers: System information (as on gamepadconnected), the mouse emulation entry of an open Stream Menu and the
// controllers of an open button mapping menu.
window.addEventListener('gamepadvalidated', function(e) {
  console.log('%c[index.js, gamepadvalidated]', 'color: green;', 'Gamepad ' + e.detail.gamepad + ' counts as a controller now, listing it.');
  if (!isInGame) {
    loadSystemInfo();
  }
  if (isStreamMenuOpen) {
    updateStreamMenu();
  }
  ButtonMappingMenu.refreshControllers();
});
