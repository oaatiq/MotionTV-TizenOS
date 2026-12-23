// The parts of Samsung's TV web APIs (webapis) and the Tizen web device APIs (tizen) that this proof
// of concept calls. Written from Samsung's and Tizen's API references; every call site still guards
// for the object being absent (a desktop browser, or a TV whose firmware lacks a method), so these
// declarations mark everything optional rather than promise it exists.

interface AVPlayListener {
  onbufferingstart?: () => void;
  onbufferingprogress?: (percent: number) => void;
  onbufferingcomplete?: () => void;
  oncurrentplaytime?: (currentTimeMs: number) => void;
  onstreamcompleted?: () => void;
  onevent?: (eventType: string, eventData: string) => void;
  onerror?: (eventType: string) => void;
  /** Newer firmware (around Tizen 6.0): an error with a JSON detail string. */
  onerrormsg?: (eventType: string, detail: string) => void;
  onsubtitlechange?: (duration: number, text: string, type: number, attributes: unknown) => void;
  ondrmevent?: (drmEvent: string, drmData: unknown) => void;
}

interface AVPlayStreamInfo {
  index: number;
  type: string;
  extra_info: string;
}

interface AVPlay {
  open(url: string): void;
  close(): void;
  prepareAsync(success: () => void, error: (e: WebApiError) => void): void;
  play(): void;
  stop(): void;
  pause(): void;
  getState(): string;
  setListener(listener: AVPlayListener): void;
  setDisplayRect(x: number, y: number, width: number, height: number): void;
  setDisplayMethod?(method: string): void;
  setStreamingProperty?(name: string, value: string): void;
  getStreamingProperty?(name: string): string;
  setBufferingParam?(option: string, unit: string, amount: number): void;
  setTimeoutForBuffering?(seconds: number): void;
  getCurrentStreamInfo?(): AVPlayStreamInfo[];
  getTotalTrackInfo?(): AVPlayStreamInfo[];
  getDuration?(): number;
  getCurrentTime?(): number;
  seekTo?(milliseconds: number, success?: () => void, error?: (e: WebApiError) => void): void;
  setSelectTrack?(type: string, index: number): void;
  getVersion?(): string;
  suspend?(): void;
  restore?(url: string, resumeTimeMs?: number, prepare?: boolean): void;
}

/** Samsung's store of AVPlay instances (Tizen 2018 and later): each getPlayer() is a player of its own. */
interface AVPlayStore {
  getPlayer?(): AVPlay;
}

interface WebApiError {
  name?: string;
  message?: string;
  code?: number;
}

interface ProductInfo {
  getModel?(): string;
  getRealModel?(): string;
  getModelCode?(): string;
  getFirmware?(): string;
  getVersion?(): string;
  getSmartTVServerVersion?(): string;
  getSmartTVServerType?(): number;
  isUdPanelSupported?(): boolean;
  is8KPanelSupported?(): boolean;
}

interface WebApisNetwork {
  getActiveConnectionType?(): number;
  isConnectedToGateway?(): boolean;
  addNetworkStateChangeListener?(listener: (state: number) => void): number;
  NetworkState?: { [name: string]: number };
}

interface WebApis {
  avplay?: AVPlay;
  avplaystore?: AVPlayStore;
  productinfo?: ProductInfo;
  network?: WebApisNetwork;
  appcommon?: {
    setScreenSaver?(state: number, success?: () => void, error?: (e: WebApiError) => void): void;
    AppCommonScreenSaverState?: { SCREEN_SAVER_OFF: number; SCREEN_SAVER_ON: number };
  };
}

interface TizenSupportedKey {
  name: string;
  code: number;
}

interface TizenDownloadCallback {
  onprogress?: (id: number, receivedSize: number, totalSize: number) => void;
  onpaused?: (id: number) => void;
  oncanceled?: (id: number) => void;
  oncompleted?: (id: number, path: string) => void;
  onfailed?: (id: number, error: WebApiError) => void;
}

interface TizenFileHandle {
  readString(count?: number, inputEncoding?: string): string;
  close(): void;
}

interface TizenLegacyFile {
  readAsText(success: (text: string) => void, error?: (e: WebApiError) => void, encoding?: string): void;
  resolve?(path: string): TizenLegacyFile;
}

interface Tizen {
  tvinputdevice?: {
    getSupportedKeys?(): TizenSupportedKey[];
    registerKey?(name: string): void;
    registerKeyBatch?(names: string[], success?: () => void, error?: (e: WebApiError) => void): void;
  };
  systeminfo?: {
    getCapability?(key: string): unknown;
    /** Bytes of memory free now. */
    getAvailableMemory?(): number;
    getPropertyValue?(property: string, success: (value: any) => void, error?: (e: WebApiError) => void): void;
  };
  application?: {
    getCurrentApplication?(): { exit(): void; hide?(): void; appInfo?: { id?: string; version?: string } };
  };
  download?: {
    start(request: unknown, callback?: TizenDownloadCallback): number;
    cancel?(id: number): void;
    getMIMEType?(id: number): string;
  };
  DownloadRequest?: new (url: string, destination?: string, fileName?: string, networkType?: string, httpHeader?: { [name: string]: string }) => unknown;
  filesystem?: {
    openFile?(path: string, mode: string): TizenFileHandle;
    deleteFile?(path: string, success?: () => void, error?: (e: WebApiError) => void): void;
    resolve?(location: string, success: (file: TizenLegacyFile) => void, error?: (e: WebApiError) => void, mode?: string): void;
  };
}

/** Written by tools/package.sh into js/build-info.js: which config.xml variant this package was built with. */
interface BuildInfo {
  access?: string;
  builtAt?: string;
  commit?: string;
}

interface Window {
  webapis?: WebApis;
  tizen?: Tizen;
  MOTIONTV_BUILD?: BuildInfo;
}
