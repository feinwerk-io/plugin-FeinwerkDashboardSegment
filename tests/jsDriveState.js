/**
 * The segment to come back to (run: `node tests/jsDriveState.js` from the plugin dir). Code review 2026-11-29: the
 * segment the user had before a dashboard default drove the top was kept in memory only and taken once per page load,
 * so a reload of a dashboard with a default made the default "the user's segment", and a segment picked by hand between
 * two dashboards with a default was forgotten. It is now kept per browser tab and taken on every entry while nothing is
 * driven.
 */
process.on('unhandledRejection', function (e) { console.error('UNHANDLED REJECTION:', e); process.exit(1); });
process.on('uncaughtException', function (e) { console.error('UNCAUGHT:', e); process.exit(1); });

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
var $ = function (arg) { if (typeof arg === 'function') { arg(); return; } return jq(); };
$.extend = Object.assign;
$.Deferred = function () {
    var d = { resolve: function () { return d; }, reject: function () { return d; }, promise: function () { return Promise.resolve(false); } };
    return d;
};

// what this tab kept before a reload of dashboard 8, whose default is X: the user had 'browserCode==ch' before
var CASE = process.argv[2] || 'reload';
// 'reload': the tab reloads dashboard 8 (its default at the top); 'bookmark': the tab opens a page with another segment;
// 'otheruser': another user signed in in the same tab
var store = { fwdsDriveState: JSON.stringify({ login: CASE === 'otheruser' ? 'someone' : 'tester', baseline: 'browserCode==ch', applied: 'deviceType==smartphone' }) };
var dashboard = '8';
var settingsFor = {
    '7': { widgets: {}, defaultAction: null },
    '8': { widgets: {}, defaultAction: { action: 'set', segment: 'deviceType==smartphone' } },
    '9': { widgets: {}, defaultAction: { action: 'set', segment: 'visitorType==new' } },
};
global.window = {};
window.console = console;
window.$ = $; window.jQuery = $;
window.sessionStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); },
    removeItem: function (k) { delete store[k]; },
};
window.location = { hash: '' };
window.broadcast = {
    getValueFromHash: function (k) { return ({ category: dashboard === '' ? 'General_Visitors' : 'Dashboard_Dashboard', subcategory: dashboard, idSite: '1' })[k] || ''; },
    getValueFromUrl: function () { return ''; },
};
var hashCalls = [];
window.CoreHome = { MatomoUrl: {
    // after the reload the top shows the default, as the bookmark or reload of dashboard 8 has it
    hashParsed: { value: { segment: CASE === 'bookmark' ? 'visitorType==returning' : 'deviceType==smartphone' } },
    urlParsed: { value: {} },
    get parsed() { var h = this.hashParsed.value; return { value: { segment: h.segment || this.urlParsed.value.segment || '' } }; },
    updateHash: function (params) { hashCalls.push(params.segment); window.CoreHome.MatomoUrl.hashParsed.value = params; },
} };
var piwikHandlers = {};
window.piwik = { idSite: 1, token_auth: 't', userLogin: 'tester', on: function (n, fn) { (piwikHandlers[n] = piwikHandlers[n] || []).push(fn); } };
window.ajaxHelper = function () {
    var get = {};
    return {
        addParams: function (p, where) { if (where === 'get') { Object.assign(get, p); } },
        withTokenInUrl: function () {}, setFormat: function () {}, setErrorCallback: function () {},
        send: function () {
            if (get.action === 'getSettings') { return Promise.resolve(JSON.parse(JSON.stringify(settingsFor[get.idDashboard] || { widgets: {}, defaultAction: null }))); }
            return Promise.resolve([]);
        },
    };
};
window.widgetsHelper = { loadWidgetAjax: function () { return {}; } };
global._pk_translate = function (k) { return k; };
window.setTimeout = function (fn, ms) { return setTimeout(fn, ms || 0); };
window.clearTimeout = function (t) { return clearTimeout(t); };
window.MutationObserver = function () { return { observe: function () {} }; };
global.document = { createTextNode: function () { return {}; }, getElementById: function () { return {}; } };

require('../javascripts/dashboardSegment.js');
var DS = window.FeinwerkDashboardSegment;
var failures = [];
function check(ok, what) { if (!ok) { failures.push(what); } }
function tick(ms) { return new Promise(function (r) { setTimeout(r, ms || 20); }); }
function top() { return window.CoreHome.MatomoUrl.hashParsed.value.segment || ''; }
function rendered() { window.widgetsHelper.loadWidgetAjax('w', {}, function () {}, function () {}); return tick(); }
function enter(id) {
    dashboard = id;
    (piwikHandlers['Dashboard.loadDashboard'] || []).forEach(function (fn) { fn(); });
    return tick().then(rendered);
}

if (CASE !== 'reload') {
    // the kept state does not count here: the page keeps its own segment and the state goes
    tick().then(rendered).then(function () { return enter('7'); }).then(function () {
        var want = CASE === 'bookmark' ? 'visitorType==returning' : 'deviceType==smartphone';
        check(top() === want, CASE + ': the page keeps its own segment, top is ' + JSON.stringify(top()));
        check(store.fwdsDriveState === undefined, CASE + ': the kept state goes');
        if (failures.length) { failures.forEach(function (f) { console.error('FAIL: ' + f); }); process.exit(1); }
        process.exit(0);
    });
    return;
}
// the other cases run in their own process (the script reads the kept state once at start)
['bookmark', 'otheruser'].forEach(function (c) {
    var r = require('child_process').spawnSync(process.execPath, [__filename, c], { encoding: 'utf8' });
    if (r.status !== 0) { failures.push(c + ': ' + (r.stderr || r.stdout).trim()); }
});

tick().then(rendered)
    // 1. after a reload of dashboard 8 the kept state counts, not the default at the top
    .then(function () {
        check(DS.baselineSegment === 'browserCode==ch', 'after a reload the user\'s segment is the kept one, got ' + JSON.stringify(DS.baselineSegment));
        return enter('7');
    })
    .then(function () {
        check(top() === 'browserCode==ch', 'leaving for a dashboard without a default brings the user\'s segment back, top is ' + JSON.stringify(top()));
        check(store.fwdsDriveState === undefined, 'nothing driven, nothing kept');
        // 2. the user picks a segment by hand on dashboard 7, then opens dashboard 9 with a default and comes back
        window.CoreHome.MatomoUrl.hashParsed.value = { segment: 'browserCode==ff' };
        return enter('9');
    })
    .then(function () {
        check(top() === 'visitorType==new', 'dashboard 9 drives its default, top is ' + JSON.stringify(top()));
        check(JSON.parse(store.fwdsDriveState || '{}').baseline === 'browserCode==ff', 'the hand-picked segment is kept per tab, got ' + store.fwdsDriveState);
        return enter('7');
    })
    .then(function () {
        check(top() === 'browserCode==ff', 'the hand-picked segment comes back, not the one before it, top is ' + JSON.stringify(top()));
    })
    .then(function () {
        if (failures.length) {
            failures.forEach(function (f) { console.error('FAIL: ' + f); });
            process.exit(1);
        }
        console.log('DRIVE-STATE OK: the segment to come back to survives a reload, follows the user\'s own picks, and a page with its own segment or another user keeps theirs');
        process.exit(0);
    });
