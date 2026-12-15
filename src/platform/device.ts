// The device inventory the test plan asks for with every result: model, firmware, Tizen version,
// browser engine and network connection. Each value is read separately and a failure is kept as
// the error it gave, so the inventory shows what a given TV can and cannot tell an app.
//
// Left out on purpose: the DUID and MAC addresses (they identify the set), the Wi-Fi network's
// name and the TV's IP address.

import { timeZoneFacts } from './timeFormat';

export interface DeviceSummary {
  platform: string;
  tvModel: string | null;
  firmware: string | null;
  tizenVersion: string | null;
  chromium: string | null;
  connection: string | null;
  buildAccess: string;
}

export interface Inventory {
  summary: DeviceSummary;
  /** Every value read, by where it came from; failures as "error: …". */
  values: { [key: string]: string };
}

function win(): Window {
  return window;
}

function describe(e: any): string {
  if (!e) return 'error';
  return 'error: ' + (e.name ? e.name + ': ' : '') + (e.message || String(e));
}

function read(values: { [key: string]: string }, key: string, fn: () => any): string | null {
  try {
    var v = fn();
    if (v === undefined) {
      values[key] = 'unavailable';
      return null;
    }
    values[key] = String(v);
    return v === null ? null : String(v);
  } catch (e) {
    values[key] = describe(e);
    return null;
  }
}

function property(name: string): Promise<any> {
  return new Promise(function (resolve) {
    var sys = win().tizen && win().tizen!.systeminfo;
    if (!sys || !sys.getPropertyValue) {
      resolve('unavailable');
      return;
    }
    var timer = setTimeout(function () { resolve('error: no answer in 3 s'); }, 3000);
    try {
      sys.getPropertyValue(name, function (value) {
        clearTimeout(timer);
        resolve(value);
      }, function (e) {
        clearTimeout(timer);
        resolve(describe(e));
      });
    } catch (e) {
      clearTimeout(timer);
      resolve(describe(e));
    }
  });
}

var CAPABILITIES = [
  'http://tizen.org/feature/platform.version',
  'http://tizen.org/feature/profile',
  'http://tizen.org/system/platform.name',
  'http://tizen.org/system/model_name',
  'http://tizen.org/system/manufacturer',
  'http://tizen.org/system/build.string',
  'http://tizen.org/system/build.date',
  'http://tizen.org/feature/screen.width',
  'http://tizen.org/feature/screen.height',
  'http://tizen.org/feature/network.ethernet',
  'http://tizen.org/feature/network.wifi',
  'http://tizen.org/feature/download',
  'http://tizen.org/feature/web.service'
];

var CONNECTION_TYPES = ['DISCONNECTED', 'WIFI', 'CELLULAR', 'ETHERNET'];

/** Samsung's published Tizen version for each model year of TV (Samsung's "Specifications" page). */
var TIZEN_YEARS: { [version: string]: string } = {
  '2.3': '2015', '2.4': '2016', '3.0': '2017', '4.0': '2018', '5.0': '2019', '5.5': '2020',
  '6.0': '2021', '6.5': '2022', '7.0': '2023', '8.0': '2024', '9.0': '2025', '10.0': '2026'
};

export function buildAccess(): string {
  var info = win().MOTIONTV_BUILD;
  return info && info.access ? info.access : 'unknown';
}

export function isTizen(): boolean {
  return !!(win().tizen || /Tizen/i.test(navigator.userAgent));
}

/** Reads the inventory. Never fails: what cannot be read is said so. */
export function collectInventory(): Promise<Inventory> {
  var values: { [key: string]: string } = {};
  var w = win();
  var ua = navigator.userAgent;
  values['navigator.userAgent'] = ua;
  var chromium = /Chrome\/(\d+(?:\.\d+)*)/.exec(ua);
  var tizenInUa = /Tizen (\d+\.\d+)/.exec(ua);
  values['location.protocol'] = location.protocol;
  values['location.origin'] = String((location as any).origin);
  values['window.inner'] = window.innerWidth + 'x' + window.innerHeight;
  values['screen'] = screen.width + 'x' + screen.height + ' @' + (window.devicePixelRatio || 1);
  values['timezoneOffsetMin'] = String(new Date().getTimezoneOffset());
  var zone = timeZoneFacts();
  values['tvTimezone'] = zone.tv === null ? 'unknown' : zone.tv;
  values['tvOffsetMin'] = String(zone.tvOffsetMin);
  values['tvZoneDataSaysMin'] = zone.tvSaysMin === null ? 'unknown' : String(zone.tvSaysMin);
  values['newerZoneRule'] = zone.newerRule ? 'yes' : 'no';
  values['wallClock'] = new Date().toISOString();
  values['build.access'] = buildAccess();
  var build = w.MOTIONTV_BUILD;
  values['build.builtAt'] = build && build.builtAt ? build.builtAt : 'unknown';
  values['build.commit'] = build && build.commit ? build.commit : 'unknown';

  var p = w.webapis && w.webapis.productinfo;
  var model = read(values, 'productinfo.getModel', function () { return p && p.getModel ? p.getModel() : undefined; });
  var realModel = read(values, 'productinfo.getRealModel', function () { return p && p.getRealModel ? p.getRealModel() : undefined; });
  read(values, 'productinfo.getModelCode', function () { return p && p.getModelCode ? p.getModelCode() : undefined; });
  var firmware = read(values, 'productinfo.getFirmware', function () { return p && p.getFirmware ? p.getFirmware() : undefined; });
  read(values, 'productinfo.getVersion', function () { return p && p.getVersion ? p.getVersion() : undefined; });
  read(values, 'productinfo.getSmartTVServerVersion', function () { return p && p.getSmartTVServerVersion ? p.getSmartTVServerVersion() : undefined; });
  read(values, 'productinfo.isUdPanelSupported', function () { return p && p.isUdPanelSupported ? p.isUdPanelSupported() : undefined; });
  read(values, 'productinfo.is8KPanelSupported', function () { return p && p.is8KPanelSupported ? p.is8KPanelSupported() : undefined; });
  read(values, 'avplay.getVersion', function () { var a = w.webapis && w.webapis.avplay; return a && a.getVersion ? a.getVersion() : undefined; });

  var n = w.webapis && w.webapis.network;
  var connType = read(values, 'network.getActiveConnectionType', function () { return n && n.getActiveConnectionType ? n.getActiveConnectionType() : undefined; });
  read(values, 'network.isConnectedToGateway', function () { return n && n.isConnectedToGateway ? n.isConnectedToGateway() : undefined; });
  var connection = connType !== null && CONNECTION_TYPES[Number(connType)] ? CONNECTION_TYPES[Number(connType)] : null;

  var caps: { [key: string]: string | null } = {};
  var sys = w.tizen && w.tizen.systeminfo;
  for (var i = 0; i < CAPABILITIES.length; i++) {
    (function (key: string) {
      caps[key] = read(values, 'capability ' + key.replace('http://tizen.org/', ''), function () {
        return sys && sys.getCapability ? sys.getCapability(key) : undefined;
      });
    })(CAPABILITIES[i]);
  }
  var tizenVersion = caps['http://tizen.org/feature/platform.version'] || (tizenInUa ? tizenInUa[1] : null);
  if (tizenVersion) {
    var major = /^(\d+\.\d+)/.exec(tizenVersion);
    values['derived.modelYearFromTizenVersion'] = major && TIZEN_YEARS[major[1]] ? TIZEN_YEARS[major[1]] + ' (derived, check the label on the TV)' : 'unknown';
  }

  return Promise.all([property('BUILD'), property('DISPLAY'), property('NETWORK'), property('ETHERNET_NETWORK'), property('WIFI_NETWORK')])
    .then(function (props) {
      var b = props[0];
      if (b && typeof b === 'object') {
        values['systeminfo.BUILD.model'] = String(b.model);
        values['systeminfo.BUILD.manufacturer'] = String(b.manufacturer);
        values['systeminfo.BUILD.buildVersion'] = String(b.buildVersion);
      } else values['systeminfo.BUILD'] = String(b);
      var d = props[1];
      values['systeminfo.DISPLAY'] = d && typeof d === 'object' ? d.resolutionWidth + 'x' + d.resolutionHeight : String(d);
      var net = props[2];
      values['systeminfo.NETWORK.networkType'] = net && typeof net === 'object' ? String(net.networkType) : String(net);
      var eth = props[3];
      values['systeminfo.ETHERNET_NETWORK'] = eth && typeof eth === 'object' ? 'cable ' + eth.cable + ', status ' + eth.status : String(eth);
      var wifi = props[4];
      values['systeminfo.WIFI_NETWORK'] = wifi && typeof wifi === 'object' ? 'status ' + wifi.status + ', signal ' + wifi.signalStrength : String(wifi);
      if (!connection && net && typeof net === 'object' && net.networkType) connection = String(net.networkType);
      var summary: DeviceSummary = {
        platform: isTizen() ? 'Tizen' : 'Browser',
        tvModel: realModel || model || caps['http://tizen.org/system/model_name'] || null,
        firmware: firmware || caps['http://tizen.org/system/build.string'] || null,
        tizenVersion: tizenVersion,
        chromium: chromium ? chromium[1] : null,
        connection: connection,
        buildAccess: buildAccess()
      };
      return { summary: summary, values: values };
    });
}
