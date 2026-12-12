/**
 * Widget loads wait for the dashboard's settings (run: `node tests/jsSettingsWait.js` from the plugin dir).
 * On a slow server the plugin's settings answer came after Matomo started the widgets, and every widget
 * loaded once without the dashboard's default and once more with it. A widget load that comes before the settings of
 * the dashboard just entered waits; then it goes out once with its override, or is dropped where the default changes
 * the segment at the top (Matomo reloads every widget for that).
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

var dashboard = '7';
var answers = [];           // getSettings answers waiting to be released by the test
// what the server answers per dashboard: 7 a widget with its own segment, 8 a default, 9 nothing
var settingsFor = {
    '7': { widgets: { i1: { segment: { action: 'set', segment: 'browserCode==ff' } } }, defaultAction: null },
    '8': { widgets: {}, defaultAction: { action: 'set', segment: 'deviceType==smartphone' } },
    '9': { widgets: {}, defaultAction: null },
};
global.window = {};
window.console = console;
window.$ = $; window.jQuery = $;
window.broadcast = {
    getValueFromHash: function (k) { return ({ category: 'Dashboard_Dashboard', subcategory: dashboard, idSite: '1' })[k] || ''; },
    getValueFromUrl: function () { return ''; },
};
var hashCalls = [];
window.CoreHome = { MatomoUrl: {
    hashParsed: { value: { segment: '' } },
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
            if (get.action === 'getSettings') {
                var body = JSON.parse(JSON.stringify(settingsFor[get.idDashboard] || { widgets: {}, defaultAction: null }));
                return new Promise(function (resolve) { answers.push(function () { resolve(body); }); });
            }
            return Promise.resolve([]);
        },
    };
};
var sent = [];              // the widget requests that went out: [widget, segment]
window.widgetsHelper = { loadWidgetAjax: function (id, params) { sent.push([id, (params && params.segment) || '']); return { sent: true }; } };
global._pk_translate = function (k) { return k; };
window.setTimeout = function (fn, ms) { return setTimeout(fn, ms || 0); };
window.clearTimeout = function (t) { return clearTimeout(t); };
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
function tick(ms) { return new Promise(function (r) { setTimeout(r, ms || 15); }); }
function releaseSettings() { var list = answers; answers = []; list.forEach(function (fn) { fn(); }); return tick(); }
function load(n, extra) {
    var handles = [];
    for (var i = 0; i < n; i++) {
        // as Matomo's dashboard does: every widget gets the segment at the top in its parameters
        var top = window.CoreHome.MatomoUrl.hashParsed.value.segment || '';
        handles.push(window.widgetsHelper.loadWidgetAjax('w' + i, Object.assign({ dsSegId: 'i' + i }, top ? { segment: top } : {}, extra || {}), function () {}, function () {}));
    }
    return handles;
}
function enter(id) {
    dashboard = id;
    (piwikHandlers['Dashboard.loadDashboard'] || []).forEach(function (fn) { fn(); });
    return tick();
}

Promise.resolve()
    // 1. dashboard 7: a widget with its own segment, no default; the widgets start before the settings arrive
    .then(function () {
        sent = [];
        var handles = load(3);
        check(sent.length === 0, 'widget loads wait for the settings, sent ' + JSON.stringify(sent));
        check(handles.every(function (h) { return h && typeof h.abort === 'function'; }), 'a waiting load offers abort()');
        return releaseSettings();
    })
    .then(function () {
        check(sent.length === 3, 'after the settings every widget loads once, got ' + JSON.stringify(sent));
        check(JSON.stringify(sent[1]) === JSON.stringify(['w1', 'browserCode==ff']), 'the widget with an override loads with it, got ' + JSON.stringify(sent));
        sent = [];
        load(2);
        check(sent.length === 2, 'once the settings are known widgets load at once, got ' + JSON.stringify(sent));
    })
    // 2. a waiting load that Matomo aborts never goes out (dashboard 9: no default, nothing to restore at the top)
    .then(function () { return enter('9'); })
    .then(function () {
        sent = [];
        var handles = load(2);
        if (handles[0] && typeof handles[0].abort === 'function') { handles[0].abort(); }
        return releaseSettings();
    })
    .then(function () {
        check(sent.length === 1 && sent[0][0] === 'w1', 'an aborted waiting load stays unsent, got ' + JSON.stringify(sent));
    })
    // 3. dashboard 8 with a default: the waiting loads are dropped, the segment at the top changes (Matomo reloads all)
    .then(function () {
        settingsFor['8'] = { widgets: {}, defaultAction: { action: 'set', segment: 'deviceType==smartphone' } };
        return enter('8');
    })
    .then(function () {
        sent = []; hashCalls = [];
        load(3);
        check(sent.length === 0, 'dashboard 8: widget loads wait, sent ' + JSON.stringify(sent));
        return releaseSettings();
    })
    .then(function () {
        check(hashCalls[hashCalls.length - 1] === 'deviceType==smartphone', 'the default goes to the top, got ' + JSON.stringify(hashCalls));
        check(sent.length === 0, 'no load without the default: Matomo reloads the widgets for the new segment, got ' + JSON.stringify(sent));
        sent = [];
        load(3);
        check(sent.length === 3 && sent.every(function (r) { return r[1] === 'deviceType==smartphone'; }), 'the reload carries the default, got ' + JSON.stringify(sent));
    })
    // 4. leaving it for a dashboard without a default puts the earlier segment back: Matomo reloads, nothing goes out twice
    .then(function () { return enter('9'); })
    .then(function () {
        sent = []; hashCalls = [];
        load(2);
        return releaseSettings();
    })
    .then(function () {
        check(hashCalls[hashCalls.length - 1] === '', 'the earlier segment comes back at the top, got ' + JSON.stringify(hashCalls));
        check(sent.length === 0, 'no load with the old segment, got ' + JSON.stringify(sent));
    })
    // 5. switching dashboards while loads wait: the loads of the dashboard left never go out
    .then(function () { return enter('7'); })
    .then(function () {
        sent = [];
        load(2);                                  // dashboard 7's widgets wait for its settings
        return enter('9');                        // the user opens dashboard 9 before they arrive
    })
    .then(function () {
        load(1, { dsSegId: 'z9' });               // dashboard 9's widget
        return releaseSettings();
    })
    .then(function () {
        check(sent.length === 1 && sent[0][0] === 'w0', 'only the new dashboard\'s load goes out, got ' + JSON.stringify(sent));
    })
    // 6. Matomo renders the dashboard again while a widget waits: only the new widget's load goes out
    .then(function () { return enter('7'); })
    .then(function () {
        sent = [];
        onPage = [el('w0')]; load(1);
        onPage = [el('w0')]; load(1);             // a new element, the first one has left the page
        return releaseSettings();
    })
    .then(function () {
        check(sent.length === 1, 'a widget rendered twice while waiting loads once, got ' + JSON.stringify(sent));
        onPage = [];
    })
    // 7. Feinwerk Dashboard Sharing re-reads the settings during the first read: the waiting loads go out with it
    .then(function () { return enter('9'); })
    .then(function () {
        sent = [];
        load(2);
        DS.onSynced('9');                         // a second read; the first one's answer is stale now
        return releaseSettings();
    })
    .then(function () {
        check(sent.length === 2, 'loads waiting during a re-sync go out when it answers, got ' + JSON.stringify(sent));
    })
    .then(function () {
        if (failures.length) {
            failures.forEach(function (f) { console.error('FAIL: ' + f); });
            process.exit(1);
        }
        console.log('SETTINGS-WAIT OK: widget loads wait for the dashboard\'s settings and go out once');
        process.exit(0);
    });
