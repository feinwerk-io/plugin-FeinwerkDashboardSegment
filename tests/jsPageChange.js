/**
 * Opening a dashboard by a click in Matomo's menu (run: `node tests/jsPageChange.js` from the plugin dir). Matomo aborts
 * every request in globalAjaxQueue on such a page change, and the promise of an aborted ajaxHelper request never
 * settles. The plugin's own requests must survive that: otherwise the dashboard's settings never arrive, its widgets
 * wait for the emergency timer and its default never reaches the top.
 *
 * And no widget may stay empty because it waited: whatever gets lost on the way, every load goes out in the end, unless
 * its widget has left the page.
 *
 * Runs once per Matomo behaviour: 'field' (ajaxHelper knows `abortable`) and 'nofield' (Matomo 5.0: every request goes
 * into the queue).
 */
process.on('unhandledRejection', function (e) { console.error('UNHANDLED REJECTION:', e); process.exit(1); });
process.on('uncaughtException', function (e) { console.error('UNCAUGHT:', e); process.exit(1); });

var CASE = process.argv[2];
if (!CASE) {
    var bad = 0;
    ['field', 'nofield'].forEach(function (c) {
        var r = require('child_process').spawnSync(process.execPath, [__filename, c], { encoding: 'utf8' });
        if (r.status !== 0) { bad++; console.error(c + ': ' + (r.stderr || r.stdout).trim()); }
    });
    if (bad) { process.exit(1); }
    console.log('PAGE-CHANGE OK: the plugin\'s requests survive Matomo\'s page change, late answers stay with their dashboard');
    process.exit(0);
}

function jq() {
    var o = function () { return o; };
    ['find', 'first', 'each', 'on', 'one', 'attr', 'append', 'prepend', 'after', 'before', 'next', 'remove', 'text',
        'addClass', 'hide', 'show', 'empty', 'css', 'dashboardWidget', 'dashboard', 'data', 'trigger', 'map', 'filter',
        'val', 'prop', 'is', 'toggleClass', 'closest'].forEach(function (m) { o[m] = function () { return o; }; });
    o.length = 0;
    o.attr = function (name, value) { return arguments.length > 1 ? o : ''; };
    o.val = function () { return ''; };
    o.is = function () { return false; };
    o.hasClass = function () { return false; };
    o.dashboard = function () { return ''; };
    return o;
}
var docHandlers = {};
var area = { loads: 0, readOnly: false, widgets: [] };
var $ = function (arg) {
    if (typeof arg === 'function') { arg(); return; }
    var o = jq();
    if (arg === global.document) { o.on = function (name, fn) { docHandlers[name] = fn; return o; }; }
    if (arg === '[widgetId]') { o.each = function (fn) { area.widgets.forEach(function (id) { fn.call({ id: id }); }); return o; }; }
    if (arg && typeof arg === 'object' && 'id' in arg) {
        o.dashboardWidget = function (what) { return what === 'instance' && arg.id ? { element: o, uniqueId: arg.id } : undefined; };
    }
    if (arg === '#dashboardWidgetsArea') {
        Object.defineProperty(o, 'length', { value: 1 }); // a function's own length is read-only
        o.hasClass = function () { return area.readOnly; };
        o.dashboard = function (what) { if (what === 'loadDashboard') { area.loads++; } return ''; };
    }
    return o;
};
$.extend = Object.assign;
$.Deferred = function () {
    var d = { resolve: function () { return d; }, reject: function () { return d; }, promise: function () { return Promise.resolve(false); } };
    return d;
};

var dashboard = '7';
var settingsFor = {
    '7': { widgets: { i1: { segment: { action: 'set', segment: 'browserCode==ff' } } }, defaultAction: null },
    '8': { widgets: {}, defaultAction: { action: 'set', segment: 'deviceType==smartphone' } },
    '9': { widgets: {}, defaultAction: null },
};
var segmentList = [{ definition: 'a==1', name: 'First site' }];
global.window = {};
window.console = console;
window.$ = $; window.jQuery = $;
window.broadcast = {
    getValueFromHash: function (k) {
        if (k === 'segment') { return encodeURIComponent(address); }
        return ({ category: dashboard === null ? 'General_Visitors' : 'Dashboard_Dashboard', subcategory: dashboard, idSite: '1' })[k] || '';
    },
    getValueFromUrl: function () { return ''; },
};
var hashCalls = [];
// The address changes at once, Matomo's hashParsed follows a moment later (with the hashchange event)
var address = '';
var extraHash = '';         // further parameters in the address
var written = [];           // what the plugin wrote into it
window.location = { get hash() { return '#?segment=' + encodeURIComponent(address) + extraHash; } };
function setAddress(segment, now) {
    address = segment;
    var follow = function () { window.CoreHome.MatomoUrl.hashParsed.value = { segment: address }; };
    if (now) { follow(); } else { setTimeout(follow, 1); }
}
window.CoreHome = { MatomoUrl: {
    parse: function (query) {
        var out = {};
        query.split('&').forEach(function (pair) { var i = pair.indexOf('='); if (i > 0) { out[pair.slice(0, i)] = decodeURIComponent(pair.slice(i + 1)); } });
        return out;
    },
    hashParsed: { value: { segment: '' } },
    urlParsed: { value: {} },
    get parsed() { var h = this.hashParsed.value; return { value: { segment: h.segment || this.urlParsed.value.segment || '' } }; },
    updateHash: function (params) { hashCalls.push(params.segment); written.push(params); setAddress(params.segment || ''); },
} };
var piwikHandlers = {};
var windowListeners = {};
window.addEventListener = function (name, fn) { (windowListeners[name] = windowListeners[name] || []).push(fn); };
window.piwik = { idSite: 1, token_auth: 't', userLogin: 'tester', on: function (n, fn) { (piwikHandlers[n] = piwikHandlers[n] || []).push(fn); } };

// Matomo's queue and ajaxHelper, as far as an abort goes
window.globalAjaxQueue = [];
window.globalAjaxQueue.abort = function () {
    this.forEach(function (x) { if (x && x.abort) { x.abort(); } });
    this.splice(0, this.length);
};
var requests = [];      // every request sent: { action, get, post, done, aborted, answer(), lose() }
window.ajaxHelper = function () {
    var get = {}; var post = {};
    var helper = {
        requestHandle: null,
        addParams: function (p, where) { Object.assign(where === 'get' ? get : post, p); },
        withTokenInUrl: function () {}, setFormat: function () {}, setErrorCallback: function () {},
        send: function () {
            var fails = [];
            var req = { action: get.action, get: get, post: post, done: false, aborted: false };
            var handle = {
                status: 200,
                fail: function (fn) { fails.push(fn); return handle; },
                abort: function () { if (!req.done) { req.aborted = true; req.lose(); } },
            };
            // no answer (aborted, connection lost): status 0, and ajaxHelper's promise stays open
            req.lose = function () { req.done = true; handle.status = 0; fails.forEach(function (fn) { fn(handle); }); };
            helper.requestHandle = handle;
            if (CASE === 'nofield' || helper.abortable) { window.globalAjaxQueue.push(handle); }
            requests.push(req);
            return new Promise(function (resolve) {
                req.answer = function () {
                    if (req.done) { return; }
                    req.done = true;
                    if (get.action === 'getSettings') { resolve(JSON.parse(JSON.stringify(settingsFor[get.idDashboard]))); return; }
                    if (get.action === 'getSegments') { resolve(req.list || segmentList); return; }
                    resolve({ result: 'success' });
                };
            });
        },
    };
    if (CASE === 'field') { helper.abortable = true; }
    return helper;
};
var sent = [];
window.widgetsHelper = { loadWidgetAjax: function (id, params) { sent.push([id, (params && params.segment) || '']); return { sent: true }; } };
global._pk_translate = function (k) { return k; };
// the waiting limits (a second and more) run only when the test says so
var longTimers = [];
var pendingLong = {};
var longId = 0;
window.setTimeout = function (fn, ms) {
    if (ms >= 1000) { longTimers.push(ms); longId++; pendingLong['long' + longId] = fn; return 'long' + longId; }
    return setTimeout(fn, Math.min(ms || 0, 5));
};
window.clearTimeout = function (t) { if (typeof t === 'string') { delete pendingLong[t]; return; } clearTimeout(t); };
function timeUp() { var list = pendingLong; pendingLong = {}; Object.keys(list).forEach(function (k) { list[k](); }); return tick(); }
window.MutationObserver = function () { return { observe: function () {} }; };
var onPage = [];             // the widget elements on the page
function el(id) { return { getAttribute: function (n) { return n === 'widgetId' ? id : null; } }; }
global.document = {
    createTextNode: function () { return {}; }, getElementById: function () { return {}; },
    querySelectorAll: function (sel) { return sel === '[widgetId]' ? onPage : []; },
    documentElement: { contains: function (e) { return onPage.indexOf(e) !== -1; } },
};

require('../javascripts/dashboardSegment.js');
var DS = window.FeinwerkDashboardSegment;
var failures = [];
function check(ok, what) { if (!ok) { failures.push(what); } }
function tick(ms) { return new Promise(function (r) { setTimeout(r, ms || 10); }); }
function open(action) { return requests.filter(function (r) { return !r.done && (!action || r.action === action); }); }
function answer(action) { open(action).forEach(function (r) { r.answer(); }); return tick(); }
function load(n) {
    for (var i = 0; i < n; i++) {
        var top = window.broadcast.getValueFromHash('segment');
        window.widgetsHelper.loadWidgetAjax('w' + i, Object.assign({ dsSegId: 'i' + i }, top ? { segment: top } : {}), function () {}, function () {});
    }
}
// a click in the menu: the plugin sees the new address first, then Matomo's page change aborts the queue
function click(id) {
    dashboard = id;
    windowListeners.hashchange.forEach(function (fn) { fn(); });
    window.globalAjaxQueue.abort();
    return tick();
}

function top() { return address; }
// the user picks a segment at the top
function pick(segment) { setAddress(segment, true); window.globalAjaxQueue.abort(); }
// a report page, nothing driven, nothing on its way
function fresh() {
    return click(null).then(function () { return answer(); }).then(function () {
        DS.appliedSegment = null; DS.baselineSegment = null; pendingLong = {}; requests = []; sent = []; onPage = [];
        setAddress('', true);
        return tick();
    });
}

answer().then(function () { return answer(); })
    // 1. a dashboard with a widget override, opened by a click
    .then(function () { return click('9'); }).then(function () { return answer(); }).then(function () { return answer(); })
    .then(function () { requests = []; return click('7'); })
    .then(function () {
        check(requests.some(function (r) { return r.action === 'getSettings' && !r.aborted; }), 'the settings request survives the page change');
        sent = [];
        load(3);
        check(sent.length === 0, 'the widgets wait for the settings, sent ' + JSON.stringify(sent));
        return answer('getSettings');
    })
    .then(function () {
        check(sent.length === 3 && sent[1][1] === 'browserCode==ff', 'the widgets go out with the answer, with their overrides, got ' + JSON.stringify(sent));
        return answer();
    })
    // 2. a dashboard with a default, opened by a click: the default reaches the top
    .then(function () { hashCalls = []; return click('8'); })
    .then(function () { sent = []; load(2); return answer('getSettings'); })
    .then(function () {
        check(hashCalls[hashCalls.length - 1] === 'deviceType==smartphone', 'the default reaches the top, got ' + JSON.stringify(hashCalls));
        check(longTimers.every(function (ms) { return ms <= 5000; }), 'without an answer the widgets wait 5 seconds at most, got ' + JSON.stringify(longTimers));
        return answer();
    })
    // 3. the user leaves while a save runs: it is stored, and its late answer stays away from the new dashboard
    .then(function () { return click('7'); }).then(function () { return answer(); }).then(function () { return answer(); })
    .then(function () { load(1); return tick(); })      // dashboard 7 shows: the segment from before 8 is back at the top
    .then(function () {
        check(hashCalls[hashCalls.length - 1] === '' && DS.appliedSegment === null, 'the segment from before comes back, got ' + JSON.stringify(hashCalls));
        requests = [];
        DS.lateSave = 'open';
        DS.saveWidget('i2', 'countryCode==de').then(function () { DS.lateSave = 'settled'; });
        return click('9');
    })
    .then(function () {
        var save = requests.filter(function (r) { return r.action === 'saveWidgetSegment'; })[0];
        check(save && !save.aborted, 'a save survives the page change');
        sent = [];
        load(2);
        return answer('saveWidgetSegment');
    })
    .then(function () {
        check(requests.filter(function (r) { return r.action === 'getSettings'; }).length === 1, 'the late save reads no settings again, got ' + requests.map(function (r) { return r.action; }).join(','));
        check(DS.lateSave === 'open', 'what would follow the save on the dashboard left does not run');
        return answer('getSettings');
    })
    .then(function () {
        check(sent.length === 2, 'the new dashboard\'s widgets go out with its own settings, got ' + JSON.stringify(sent));
        return answer();
    })
    // 4. the same with the save stored and its settings on the way when the user leaves
    .then(function () { return click('7'); }).then(function () { return answer(); }).then(function () { return answer(); })
    .then(function () {
        DS.lateSave = 'open';
        DS.saveWidget('i2', '').then(function () { DS.lateSave = 'settled'; });
        return answer('saveWidgetSegment');
    })
    .then(function () { return click('9'); })
    .then(function () { sent = []; load(2); return answer('getSettings'); })
    .then(function () {
        check(DS.lateSave === 'open', 'a re-read for the dashboard left ends there too');
        check(sent.length === 2, 'and the new dashboard\'s widgets load once, got ' + JSON.stringify(sent));
        check(!DS.settings.widgets.i1, 'with the new dashboard\'s settings, got ' + JSON.stringify(DS.settings));
        return answer();
    })
    // 5. the segment list: one request for all widgets, an answer for the dashboard left does not count
    .then(function () { return click('7'); })
    .then(function () { return answer('getSettings'); })
    .then(function () {
        requests.filter(function (r) { return r.action === 'getSegments' && !r.done; }).forEach(function (r) { r.list = [{ definition: 'old==1', name: 'Old' }]; });
        DS.oldCalled = 0; DS.newCalled = [];
        DS.loadSegments(function () { DS.oldCalled++; });
        check(open('getSegments').length === 1, 'one list request at a time, got ' + open('getSegments').length);
        DS.staleList = open('getSegments')[0];
        return click('9');
    })
    .then(function () { return answer('getSettings'); })
    .then(function () {
        for (var i = 0; i < 10; i++) { DS.loadSegments(function (list) { DS.newCalled.push(list); }); }
        var now = open('getSegments').filter(function (r) { return r !== DS.staleList; });
        check(now.length === 1, 'ten widgets share one list request, got ' + now.length);
        DS.staleList.answer();
        return tick();
    })
    .then(function () {
        check(DS.segments === null && DS.oldCalled === 0, 'the list of the dashboard left is not taken over, got ' + JSON.stringify(DS.segments));
        return answer('getSegments');
    })
    .then(function () {
        check(DS.newCalled.length === 10 && DS.newCalled.every(function (l) { return l.length === 1 && l[0].name === 'First site'; }), 'all ten get the list once, got ' + DS.newCalled.length);
    })
    // 6. no answer at all (connection lost): the waiting ones go on without a list, the next one asks again
    .then(function () { return click('7'); }).then(function () { return answer('getSettings'); })
    .then(function () {
        DS.lost = null;
        DS.loadSegments(function (list) { DS.lost = list; });
        open('getSegments').forEach(function (r) { r.lose(); });
        return tick();
    })
    .then(function () {
        check(Array.isArray(DS.lost) && DS.lost.length === 0, 'a lost list request does not block the menus, got ' + JSON.stringify(DS.lost));
        DS.loadSegments(function () {});
        check(open('getSegments').length === 1, 'the next menu asks again, got ' + open('getSegments').length + ', list ' + JSON.stringify(DS.segments));
        return answer();
    })
    // 7. the settings request gets lost: it is tried again, and the widgets go out with its answer
    .then(function () { return click('9'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); })
    .then(function () { requests = []; return click('7'); })
    .then(function () {
        sent = [];
        load(2);
        open('getSettings').forEach(function (r) { r.lose(); });
        return tick(30);
    })
    .then(function () {
        check(requests.filter(function (r) { return r.action === 'getSettings'; }).length === 2, 'a lost settings request is tried once more');
        check(sent.length === 0, 'the widgets still wait, sent ' + JSON.stringify(sent));
        return answer('getSettings');
    })
    .then(function () {
        check(sent.length === 2 && sent[1][1] === 'browserCode==ff', 'they go out with the second answer, got ' + JSON.stringify(sent));
        return answer();
    })
    // 8. lost twice: the widgets load without waiting for the time limit
    .then(function () { return click('9'); }).then(function () { return answer(); })
    .then(function () { return click('7'); })
    .then(function () {
        sent = [];
        load(2);
        open('getSettings').forEach(function (r) { r.lose(); });
        return tick(30);
    })
    .then(function () { open('getSettings').forEach(function (r) { r.lose(); }); return tick(30); })
    .then(function () {
        check(sent.length === 2, 'lost twice: the widgets load right away, got ' + JSON.stringify(sent));
        return answer();
    })
    // 9. the answer takes too long: the widgets load, not with the settings of the dashboard left; a later one is applied
    .then(function () { return click('8'); }).then(function () { return answer(); }).then(function () { load(1); return answer(); })
    .then(function () { return click('9'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); })
    .then(function () { return click('7'); }).then(function () { return answer(); }).then(function () { return answer(); })
    .then(function () { return click('8'); })
    .then(function () {
        check(Object.keys(DS.settings.widgets).length === 0, 'the settings of the dashboard left do not count here');
        sent = []; hashCalls = [];
        load(2);
        return timeUp();
    })
    .then(function () {
        check(sent.length === 2 && sent.every(function (r) { return r[1] === ''; }), 'time is up: the widgets load, got ' + JSON.stringify(sent));
        return answer('getSettings');
    })
    .then(function () {
        check(hashCalls[hashCalls.length - 1] === 'deviceType==smartphone', 'the late default still reaches the top, got ' + JSON.stringify(hashCalls));
        return answer();
    })
    // 10. loads left to Matomo's reload for a new segment go out themselves when that reload does not come
    .then(function () { load(1); return click('9'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); })
    .then(function () { pendingLong = {}; return click('8'); })
    .then(function () {
        onPage = [el('w0'), el('w1'), el('w2')];
        sent = [];
        load(3);
        return answer('getSettings');
    })
    .then(function () {
        check(sent.length === 0, 'the default goes to the top, Matomo reloads: nothing goes out yet, got ' + JSON.stringify(sent));
        onPage.splice(0, 1);                      // w0 was rendered anew, w1 and w2 never were
        return timeUp();
    })
    .then(function () {
        check(sent.length === 2 && sent.every(function (r) { return r[1] === 'deviceType%3D%3Dsmartphone'; }), 'they take the segment now at the top, got ' + JSON.stringify(sent));
        check(sent.length === 2 && sent[0][0] === 'w1' && sent[1][0] === 'w2', 'widgets Matomo did not reload load after all, got ' + JSON.stringify(sent));
        onPage = [];
        return answer();
    })
    // 11. the same where the change waits for the dashboard to render (the settings were there before the widgets)
    .then(function () { return click('9'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); })
    .then(function () { pendingLong = {}; return click('8'); })
    .then(function () { return answer('getSettings'); })
    .then(function () {
        onPage = [el('w0')];
        sent = [];
        load(1);
        check(sent.length === 0, 'the change is ahead: the load is left to the reload, got ' + JSON.stringify(sent));
        return tick();                            // the change runs
    })
    .then(timeUp)
    .then(function () {
        check(sent.length === 1, 'without that reload it goes out, got ' + JSON.stringify(sent));
        onPage = [];
        return answer();
    })
    // 12. the same widget twice on a dashboard: both load
    .then(function () { return click('9'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); })
    .then(function () { return click('7'); })
    .then(function () {
        onPage = [el('w0'), el('w0')];
        sent = [];
        load(1); load(1);
        return answer('getSettings');
    })
    .then(function () {
        check(sent.length === 2, 'a widget that is on the dashboard twice loads twice, got ' + JSON.stringify(sent));
        onPage = [];
        return answer();
    })
    // 13. an address change the plugin has not heard of: the widget load itself enters the dashboard
    .then(function () {
        requests = []; sent = [];
        dashboard = '9';
        load(1);
        check(open('getSettings').length === 1 && String(open('getSettings')[0].get.idDashboard) === '9', 'the settings of the dashboard shown are read, got ' + JSON.stringify(requests.map(function (r) { return [r.action, r.get.idDashboard, r.done]; })));
        return answer('getSettings');
    })
    .then(function () {
        check(sent.length === 1, 'and its widget goes out, got ' + JSON.stringify(sent));
        // 14. an error while the default is applied does not keep the widgets
        return answer();
    })
    .then(function () { return click('8'); })
    .then(function () {
        var sync = DS.syncGlobalSegmentForDashboard;
        DS.syncGlobalSegmentForDashboard = function () { throw new Error('broken'); };
        window.console = { error: function () {}, log: function () {} };
        sent = [];
        load(2);
        return answer('getSettings').then(function () { DS.syncGlobalSegmentForDashboard = sync; window.console = console; });
    })
    .then(function () {
        check(sent.length === 2, 'an error on the way does not keep the widgets, got ' + JSON.stringify(sent));
    })
    // 15. an error before the load: Matomo's own load runs
    .then(function () { return answer(); }).then(function () { return click('9'); }).then(function () { return answer(); })
    .then(function () { load(1); return tick(); })
    .then(function () {
        var query = document.querySelectorAll; var parsed = window.broadcast.getValueFromHash;
        window.console = { error: function () {}, log: function () {} };
        window.broadcast.getValueFromHash = function (k) { if (k === 'segment') { return ''; } throw new Error('broken'); };
        sent = [];
        load(2);
        window.broadcast.getValueFromHash = parsed; window.console = console;
        check(sent.length === 2, 'an error in the plugin does not keep a widget from loading, got ' + JSON.stringify(sent));
    })
    // 16. a save without any answer says so
    .then(function () {
        requests = []; DS.lateSave = 'open';
        DS.saveWidget('i2', 'a==1').then(function (saved) { DS.lateSave = saved; });
        return tick();
    })
    .then(function () { open('saveWidgetSegment').forEach(function (r) { r.lose(); }); return tick(); })
    .then(function () { check(DS.lateSave === false, 'a lost save counts as failed, got ' + DS.lateSave); return answer(); })

    // 17. coming from a default, the user picks a segment while the settings of a dashboard without one are on the way
    .then(function () { return fresh(); })
    .then(function () { pick('visitorType==new'); return click('8'); })
    .then(function () { return answer(); }).then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () { check(top() === 'deviceType==smartphone', 'default on, got ' + top()); return click('9'); })
    .then(function () { sent = []; load(2); pick('browserCode==ch'); return answer('getSettings'); })
    .then(function () { return tick(); })
    .then(function () {
        check(top() === 'browserCode==ch', 'a segment picked while waiting stands, got ' + top());
        check(sent.length === 2, 'and the widgets go out, got ' + JSON.stringify(sent));
        return click(null);
    })
    .then(function () { check(top() === 'browserCode==ch', 'it stays on the next page, got ' + top()); return answer(); })
    // 18. the same on a dashboard with a default, also where the answer comes after the time limit
    .then(function () { return fresh(); })
    .then(function () { return click('8'); })
    .then(function () { load(1); pick('browserCode==ch'); return answer('getSettings'); }).then(function () { return tick(); })
    .then(function () { check(top() === 'browserCode==ch', 'a picked segment wins over the default, got ' + top()); return answer(); })
    .then(function () { return fresh(); })
    .then(function () { return click('8'); })
    .then(function () { load(1); return timeUp(); })
    .then(function () { pick('browserCode==ch'); return answer('getSettings'); }).then(function () { return tick(); })
    .then(function () { check(top() === 'browserCode==ch', 'also after the time limit, got ' + top()); return answer(); })
    // ... but not what Matomo itself does to the address: the plugin hears of it before Matomo has read it
    .then(function () { return fresh(); })
    .then(function () {
        dashboard = '8';
        setAddress('visitorType==new');           // the segment in that address, Matomo reads it after the plugin
        (piwikHandlers['Dashboard.loadDashboard'] || []).forEach(function (fn) { fn(); });
        return tick();
    })
    .then(function () { load(1); return answer('getSettings'); }).then(function () { return tick(); })
    .then(function () {
        check(top() === 'deviceType==smartphone', 'a segment of the address is no pick, the default goes to the top, got ' + top());
        check(DS.baselineSegment === 'visitorType==new', 'and is the one to come back to, got ' + DS.baselineSegment);
        return answer();
    })
    // ... or Matomo moves the segment of the query string into the hash
    .then(function () { return fresh(); })
    .then(function () { window.CoreHome.MatomoUrl.urlParsed.value = { segment: 'visitorType==new' }; return click('8'); })
    .then(function () { setAddress('visitorType==new', true); load(1); return answer('getSettings'); })
    .then(function () { return tick(); })
    .then(function () {
        check(top() === 'deviceType==smartphone', 'moved from the query string is no pick, got ' + top());
        window.CoreHome.MatomoUrl.urlParsed.value = {};
        return answer();
    })
    // ... or what the plugin set itself, when the settings are applied once more (save, leave, come back)
    .then(function () { return fresh(); })
    .then(function () { pick('browserCode==ch'); return click('8'); }).then(function () { return answer(); })
    .then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () { DS.saveWidget('i2', 'a==1'); return click('7'); })
    .then(function () { return answer('getSettings'); }).then(function () { load(1); return tick(); })
    .then(function () { check(top() === 'browserCode==ch', 'back to the user\'s segment in between, got ' + top()); return click('8'); })
    .then(function () { return answer('getSettings'); })
    .then(function () { load(1); return tick(); })
    .then(function () { return answer('saveWidgetSegment'); }).then(function () { return answer('getSettings'); })
    .then(function () {
        check(top() === 'deviceType==smartphone' && DS.appliedSegment === 'deviceType==smartphone', 'the plugin\'s own segment is no pick, got ' + DS.appliedSegment);
        return answer();
    })
    .then(function () { return click(null); })
    .then(function () { check(top() === 'browserCode==ch', 'and the user\'s segment still comes back, got ' + top()); return answer(); })
    // 18b. the top goes back to all visits and Matomo's reload does not come: the widgets load without the old segment
    .then(function () { return fresh(); })
    .then(function () { return click('8'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () { pendingLong = {}; return click('9'); })
    .then(function () { onPage = [el('w0')]; sent = []; load(1); return answer('getSettings'); })
    .then(function () { return tick(); }).then(timeUp)
    .then(function () { check(top() === '' && sent.length === 1 && sent[0][1] === '', 'without the old segment, got ' + JSON.stringify(sent) + ' top ' + top()); return answer(); })
    // 19. lost twice, coming from a dashboard with a default: its segment does not stay at the top
    .then(function () { return fresh(); })
    .then(function () { return click('8'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () { return click('9'); })
    .then(function () { load(1); open('getSettings').forEach(function (r) { r.lose(); }); return tick(40); })
    .then(function () { open('getSettings').forEach(function (r) { r.lose(); }); return tick(40); })
    .then(function () { check(top() === '', 'the default of the dashboard left goes, got ' + top()); return answer(); })
    // 20. a save after the time limit, the first answer still open: the default of the dashboard is applied all the same
    .then(function () { return fresh(); })
    .then(function () { return click('8'); })
    .then(function () { load(1); return timeUp(); })
    .then(function () { DS.saveWidget('i2', 'a==1'); return answer('saveWidgetSegment'); })
    .then(function () { return answer('getSettings'); }).then(function () { return tick(); })
    .then(function () { check(top() === 'deviceType==smartphone', 'the default reaches the top with the re-read, got ' + JSON.stringify(top())); return answer(); })
    // 21. save, leave, come back before the save has answered: the settings are read again after it
    .then(function () { return fresh(); })
    .then(function () { return click('7'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); })
    .then(function () { DS.saveWidget('i2', 'a==1'); return click('9'); }).then(function () { return answer('getSettings'); })
    .then(function () { return click('7'); }).then(function () { return answer('getSettings'); })
    .then(function () { requests = requests.filter(function (r) { return !r.done; }); return answer('saveWidgetSegment'); })
    .then(function () { check(open('getSettings').length === 1, 'the dashboard shown again reads its settings after the save, got ' + open('getSettings').length); return answer(); })
    // 22. a failed save of the dashboard left does not touch the new one
    .then(function () { return fresh(); })
    .then(function () { return click('7'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); })
    .then(function () { DS.lateSave = 'open'; DS.saveWidget('i2', 'a==1').then(function () { DS.lateSave = 'settled'; }); return click('9'); })
    .then(function () { open('saveWidgetSegment').forEach(function (r) { r.lose(); }); return tick(20); })
    .then(function () { check(DS.lateSave === 'open', 'what follows a failed save does not run on the new dashboard'); return answer(); })
    // 23. from a read-only copy to an own dashboard: nothing is loaded again, the widgets there get their buttons
    .then(function () { return fresh(); })
    .then(function () {
        DS.decorated = [];
        DS.decorateWidget = function (widget) { DS.decorated.push(widget.uniqueId); };
        area.readOnly = true; docHandlers['fwsh:readonlychange']();
        return click('7');
    })
    .then(function () { return answer('getSegments'); })
    .then(function () {
        area.loads = 0; area.readOnly = false; area.widgets = ['copy1', 'copy2'];   // Matomo has not taken them away yet
        requests = requests.filter(function (r) { return !r.done; });
        docHandlers['fwsh:readonlychange']();
        return answer('getSegments');
    })
    .then(function () {
        check(area.loads === 0 && open('getSettings').length === 1, 'no second load, no second read, got ' + area.loads + ', ' + open('getSettings').length);
        check(DS.decorated.length === 0, 'the widgets of the copy get no buttons, got ' + JSON.stringify(DS.decorated));
        area.widgets = []; sent = []; load(2);
        return answer('getSettings');
    })
    .then(function () { check(sent.length === 2, 'the widgets load once, got ' + sent.length); return answer(); })
    .then(function () { area.readOnly = true; docHandlers['fwsh:readonlychange'](); return click('8'); })
    .then(function () { return answer('getSettings'); }).then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () {
        area.loads = 0; area.readOnly = false; area.widgets = ['w0', 'w1', null]; sent = []; requests = [];
        docHandlers['fwsh:readonlychange']();
        return answer();
    })
    .then(function () {
        check(area.loads === 0 && sent.length === 0 && open('getSettings').length === 0, 'rendered already: nothing loads again, got ' + area.loads + ', ' + sent.length);
        check(JSON.stringify(DS.decorated) === '["w0","w1"]', 'its widgets get their buttons, got ' + JSON.stringify(DS.decorated));
        check(top() === 'deviceType==smartphone', 'its default stays, got ' + top());
        area.widgets = [];
        return answer();
    })
    //     back on a report page: nothing to do
    .then(function () { area.readOnly = true; docHandlers['fwsh:readonlychange'](); return click(null); })
    .then(function () { requests = []; area.readOnly = false; docHandlers['fwsh:readonlychange'](); check(requests.length === 0, 'no request on a report page, got ' + requests.length); return tick(); })
    // 24. a copy synced by the Sharing plugin: a segment picked meanwhile stands
    .then(function () { return fresh(); })
    .then(function () { return click('8'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () { check(top() === 'deviceType==smartphone', 'the default is on, got ' + top()); pick('browserCode==ch'); DS.onSynced('8'); return answer(); })
    .then(function () { load(1); return tick(); })
    .then(function () { check(top() === 'browserCode==ch', 'a picked segment survives the sync, got ' + top()); return answer(); })
    // 25. picked while waiting, then left before the settings were there: it goes along
    .then(function () { return fresh(); })
    .then(function () { pick('visitorType==new'); return click('8'); }).then(function () { return answer(); })
    .then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () { return click('9'); })
    .then(function () { load(1); pick('browserCode==ch'); return click(null); })
    .then(function () { check(top() === 'browserCode==ch', 'the picked segment goes along, got ' + top()); return answer(); })
    // ... without a pick the user's earlier segment comes back
    .then(function () { return fresh(); })
    .then(function () { pick('visitorType==new'); return click('8'); }).then(function () { return answer(); })
    .then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () { return click('9'); }).then(function () { return click(null); })
    .then(function () { check(top() === 'visitorType==new', 'without a pick the earlier one comes back, got ' + top()); return answer(); })
    // 26. two saves after the time limit, the first answer still open: the default is applied with the last one
    .then(function () { return fresh(); })
    .then(function () { return click('8'); }).then(function () { load(1); return timeUp(); })
    .then(function () { DS.saveWidget('i2', 'a==1'); DS.saveWidget('i3', 'a==2'); return answer('saveWidgetSegment'); })
    .then(function () { var reads = open('getSettings'); reads[1].answer(); return tick().then(function () { reads[2].answer(); return tick(); }); })
    .then(function () { return tick(); })
    .then(function () { check(top() === 'deviceType==smartphone', 'the default reaches the top, got ' + top()); return answer(); })
    // 28. leaving a dashboard with a default while Matomo has not read the new address yet: the new page stays in it
    .then(function () { return fresh(); })
    .then(function () { return click('8'); }).then(function () { return answer(); }).then(function () { load(1); return tick(); }).then(function () { return answer(); })
    .then(function () {
        window.CoreHome.MatomoUrl.hashParsed.value = { segment: 'deviceType==smartphone', subcategory: '8' };   // the page left
        extraHash = '&subcategory=General_Overview';
        written = [];
        return click(null);
    })
    .then(function () {
        check(written.length === 1 && written[0].subcategory === 'General_Overview' && written[0].segment === '', 'the segment goes, the page stays, got ' + JSON.stringify(written));
        extraHash = '';
        return answer();
    })
    // 27. the settings applied twice in a row, before Matomo has read the address the plugin set: no pick
    .then(function () { return fresh(); })
    .then(function () { pick('browserCode==ch'); return click('8'); })
    .then(function () {
        load(1);
        return answer('getSettings').then(function () {
            var parsed = window.CoreHome.MatomoUrl.hashParsed;
            window.CoreHome.MatomoUrl.hashParsed = { value: { segment: 'browserCode==ch' } }; // still the old one
            DS.onSynced('8');
            return answer('getSettings').then(function () { window.CoreHome.MatomoUrl.hashParsed = parsed; setAddress(address, true); return tick(); });
        });
    })
    .then(function () { check(DS.baselineSegment === 'browserCode==ch', 'the segment to come back to is kept, got ' + DS.baselineSegment); return answer(); })
    .then(function () {
        if (failures.length) {
            failures.forEach(function (f) { console.error('FAIL: ' + f); });
            process.exit(1);
        }
        process.exit(0);
    });
