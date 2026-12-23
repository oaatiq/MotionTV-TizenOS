// A stand-in for the TV's webapis and tizen objects, for trying the app in a desktop browser.
// dev/smoke.js injects it before the page's own scripts. It imitates the calls this app makes,
// not their real behaviour: AVPlay here "plays" by ticking a clock, never decodes anything, and
// accepts any address except one with "/3." in it (the lab's gone channel). Its timings say nothing
// about a TV. tizen.download is left out on purpose: those cases must record NOT_AVAILABLE here.
//
// Every call to AVPlay is kept in window.__mock.avplayCalls so a test can check, for example, that
// moving the focus in the channel list opened nothing.

(function () {
  var mock = { avplayCalls: [], opened: [], exited: false, screenSaver: [] };
  window.__mock = mock;
  mock.gateway = function (on) { if (mock.networkListener) mock.networkListener(on ? 4 : 5); };

  function invalidState(name) {
    var e = new Error(name + ': invalid state');
    e.name = 'InvalidStateError';
    throw e;
  }

  var state = 'NONE';
  var url = null;
  var listener = {};
  var ticker = null;
  var playtime = 0;
  var prepareTimer = null;

  var FILM_MS = 600000;
  function film() { return /\/(movie|series)\//.test(url || ''); }

  function call(name, args) {
    mock.avplayCalls.push({ name: name, args: args, state: state, at: performance.now() });
  }

  var avplay = {
    open: function (u) {
      call('open', [u]);
      if (state !== 'NONE') invalidState('open');
      url = u;
      playtime = 0;
      state = 'IDLE';
      mock.opened.push(u);
    },
    close: function () {
      call('close', []);
      clearInterval(ticker);
      clearTimeout(prepareTimer);
      state = 'NONE';
      url = null;
    },
    setListener: function (l) { call('setListener', []); listener = l || {}; },
    setDisplayRect: function () { call('setDisplayRect', [].slice.call(arguments)); },
    setDisplayMethod: function () {},
    setStreamingProperty: function (name, value) {
      call('setStreamingProperty', [name, value]);
      if (state !== 'IDLE') invalidState('setStreamingProperty');
    },
    setBufferingParam: function (option, unit, amount) {
      call('setBufferingParam', [option, unit, amount]);
      if (state !== 'IDLE') invalidState('setBufferingParam');
    },
    prepareAsync: function (success, error) {
      call('prepareAsync', []);
      if (state !== 'IDLE') invalidState('prepareAsync');
      if (listener.onbufferingstart) listener.onbufferingstart();
      prepareTimer = setTimeout(function () {
        if (state !== 'IDLE') return;
        if (/\/3\./.test(url || '')) {
          if (error) error({ name: 'PLAYER_ERROR_CONNECTION_FAILED', message: 'mock: this channel is gone' });
          return;
        }
        state = 'READY';
        if (listener.onbufferingcomplete) listener.onbufferingcomplete();
        success();
      }, 120);
    },
    play: function () {
      call('play', []);
      if (state !== 'READY' && state !== 'PAUSED') invalidState('play');
      state = 'PLAYING';
      clearInterval(ticker);
      ticker = setInterval(function () {
        if (state !== 'PLAYING') return;
        playtime += 250;
        if (listener.oncurrentplaytime) listener.oncurrentplaytime(playtime);
        if (film() && playtime >= FILM_MS) {
          clearInterval(ticker);
          if (listener.onstreamcompleted) listener.onstreamcompleted();
        }
      }, 250);
    },
    // A film's or an episode's address is a ten-minute film with two sounds and one subtitles; any other
    // is a live channel, with no length.
    getDuration: function () { return film() ? FILM_MS : 0; },
    getCurrentTime: function () { return playtime; },
    seekTo: function (ms, success, error) {
      call('seekTo', [ms]);
      if (state === 'NONE' || state === 'IDLE') invalidState('seekTo');
      setTimeout(function () {
        if (!film()) { if (error) error({ name: 'InvalidStateError' }); return; }
        playtime = ms;
        if (success) success();
      }, 60);
    },
    getTotalTrackInfo: function () {
      return film() ? [
        { index: 1, type: 'AUDIO', extra_info: JSON.stringify({ fourCC: 'AAC', language: 'eng', channels: '2' }) },
        { index: 2, type: 'AUDIO', extra_info: JSON.stringify({ fourCC: 'AAC', language: 'fre', channels: '6' }) },
        { index: 3, type: 'TEXT', extra_info: JSON.stringify({ track_lang: 'ara' }) }
      ] : avplay.getCurrentStreamInfo();
    },
    setSelectTrack: function (type, index) { call('setSelectTrack', [type, index]); },
    pause: function () { call('pause', []); state = 'PAUSED'; },
    stop: function () {
      call('stop', []);
      clearInterval(ticker);
      if (state === 'NONE') invalidState('stop');
      state = 'IDLE';
    },
    getState: function () { return state; },
    getCurrentStreamInfo: function () {
      return [
        { index: 0, type: 'VIDEO', extra_info: JSON.stringify({ fourCC: 'H264', Width: '1280', Height: '720', Bit_rate: '2000000' }) },
        { index: 1, type: 'AUDIO', extra_info: JSON.stringify({ fourCC: 'AAC', language: 'und', channels: '2' }) }
      ];
    },
    getVersion: function () { return 'mock'; }
  };

  var supportedKeys = [
    { name: 'ChannelUp', code: 427 }, { name: 'ChannelDown', code: 428 },
    { name: 'ColorF0Red', code: 403 }, { name: 'ColorF1Green', code: 404 },
    { name: 'ColorF2Yellow', code: 405 }, { name: 'ColorF3Blue', code: 406 },
    { name: 'Info', code: 457 }, { name: 'VolumeUp', code: 447 },
    // A standard Samsung remote's other keys, as getSupportedKeys reports them.
    { name: 'Guide', code: 458 }, { name: 'PreviousChannel', code: 10190 }, { name: 'Menu', code: 18 },
    { name: 'MediaTrackNext', code: 10233 }, { name: 'MediaTrackPrevious', code: 10232 },
    { name: 'MediaPlayPause', code: 10252 }, { name: 'MediaPlay', code: 415 }, { name: 'MediaPause', code: 19 },
    { name: 'MediaFastForward', code: 417 }, { name: 'MediaRewind', code: 412 },
    { name: '0', code: 48 }, { name: '1', code: 49 }, { name: '2', code: 50 }, { name: '3', code: 51 }, { name: '4', code: 52 },
    { name: '5', code: 53 }, { name: '6', code: 54 }, { name: '7', code: 55 }, { name: '8', code: 56 }, { name: '9', code: 57 }
  ];

  window.webapis = {
    avplay: avplay,
    productinfo: {
      getModel: function () { return 'MOCK-TV'; },
      getRealModel: function () { return 'MOCK00TV'; },
      getModelCode: function () { return 'MOCK'; },
      getFirmware: function () { return 'T-MOCK-0000.0'; },
      getVersion: function () { return '0.0.0'; }
    },
    network: {
      getActiveConnectionType: function () { return 3; }, // ETHERNET
      isConnectedToGateway: function () { return true; },
      // The TV's own numbers for the two states the app acts on; window.__mock.gateway(false) and
      // gateway(true) send them, as a router lost and found again does.
      NetworkState: { GATEWAY_CONNECTED: 4, GATEWAY_DISCONNECTED: 5 },
      addNetworkStateChangeListener: function (listener) { mock.networkListener = listener; return 1; }
    },
    appcommon: {
      AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 },
      setScreenSaver: function (s, ok) { mock.screenSaver.push(s); if (ok) ok(); }
    }
  };

  var capabilities = {
    'http://tizen.org/feature/platform.version': '6.0',
    'http://tizen.org/feature/profile': 'TV',
    'http://tizen.org/system/platform.name': 'Tizen',
    'http://tizen.org/system/model_name': 'MOCK-TV',
    'http://tizen.org/system/manufacturer': 'mock',
    'http://tizen.org/system/build.string': 'mock-build',
    'http://tizen.org/feature/screen.width': 1920,
    'http://tizen.org/feature/screen.height': 1080
  };

  window.tizen = {
    tvinputdevice: {
      getSupportedKeys: function () { return supportedKeys.slice(); },
      registerKey: function (name) {
        for (var i = 0; i < supportedKeys.length; i++) if (supportedKeys[i].name === name) return;
        throw new Error('mock: no key ' + name);
      }
    },
    systeminfo: {
      getCapability: function (key) {
        if (key in capabilities) return capabilities[key];
        var e = new Error('mock: not supported');
        e.name = 'NotSupportedError';
        throw e;
      },
      getPropertyValue: function (property, ok, error) {
        setTimeout(function () {
          if (property === 'BUILD') ok({ model: 'MOCK-TV', manufacturer: 'mock', buildVersion: 'mock-build' });
          else if (property === 'DISPLAY') ok({ resolutionWidth: 1920, resolutionHeight: 1080 });
          else if (property === 'NETWORK') ok({ networkType: 'ETHERNET' });
          else if (error) error({ name: 'NotSupportedError', message: 'mock' });
        }, 5);
      }
    },
    application: {
      getCurrentApplication: function () {
        return { appInfo: { id: 'MoTVIptv01.MotionTV', version: '1.3.2' }, exit: function () { mock.exited = true; } };
      }
    }
  };
})();
