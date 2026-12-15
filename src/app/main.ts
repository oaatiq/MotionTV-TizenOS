// MotionTV as viewers get it: Android MotionTV's screens and nothing else (decision D-07,
// docs/parity). The start-up screen shows at once; once config.local.json has been read, MotionTV
// opens Settings on Playlists when there is no playlist yet, and TV otherwise (shell.ts).

import { boot } from './boot';
import { makeShell } from './shell';

var app = boot();
var shell = makeShell(app, {});
app.start(shell.starting);
app.configured.then(shell.route);
